import { randomUUID } from "node:crypto";
import { query, withTransaction } from "@/lib/db";
import { getActiveAiAssistant } from "@/lib/ai-assistant-config";
import { aiProviders, type AiProvider } from "@/lib/ai-assistant-providers";
import { generateVersionReport, VersionAnalysisError } from "@/lib/version-analysis";
import type { VersionReport } from "@/lib/version-history-types";

const MAX_ATTEMPTS = 3;
const LEASE_SECONDS = 120;
const RETRY_DELAY_SECONDS = 20;
const IDLE_POLL_MS = 2_000;
const ERROR_POLL_MS = 15_000;

interface AnalysisJob {
  project_id: string;
  version: number;
  attempts: number;
  status: "running" | "failed";
  claim_token: string;
  before_path: string | null;
  after_path: string | null;
}

type AnalysisResult =
  | { status: "completed"; report: VersionReport }
  | { status: "queued" | "failed"; error: string; delaySeconds?: number };

declare global {
  var __prototypeVersionAnalysisWorkerStarted: boolean | undefined;
}

async function claimNextAnalysis() {
  const result = await query<AnalysisJob>(
    `with next_job as (
       select a.project_id, a.version
         from project_version_analyses a
         join projects p on p.id = a.project_id
        where p.analysis_enabled and p.deleted_at is null
          and ((a.status = 'queued' and a.available_at <= now())
            or (a.status = 'running' and a.lease_until <= now()))
        order by a.available_at, a.project_id, a.version
        limit 1
        for update of a skip locked
     ), claimed as (
       update project_version_analyses a
          set status = case when a.attempts >= $1 then 'failed' else 'running' end,
              attempts = case when a.attempts >= $1 then a.attempts else a.attempts + 1 end,
              lease_until = case when a.attempts < $1 then clock_timestamp() + $2 * interval '1 second' end,
              claim_token = case when a.attempts < $1 then $3::uuid end,
              error = case when a.attempts >= $1 then coalesce(a.error, '版本分析超时，请重试') end
         from next_job n
        where a.project_id = n.project_id and a.version = n.version
       returning a.project_id, a.version, a.status, a.attempts, a.claim_token
     )
     select c.*, before_version.html_path as before_path,
            coalesce(after_version.html_path, case when p.current_version = c.version then p.html_path end) as after_path
       from claimed c
       join projects p on p.id = c.project_id
       left join project_version_archives before_version
         on before_version.project_id = c.project_id and before_version.version = c.version - 1
       left join project_version_archives after_version
         on after_version.project_id = c.project_id and after_version.version = c.version`,
    [MAX_ATTEMPTS, LEASE_SECONDS, randomUUID()],
  );
  return result.rows[0];
}

async function finishAnalysis(job: AnalysisJob, result: AnalysisResult) {
  const report = result.status === "completed" ? JSON.stringify(result.report) : null;
  const error = result.status === "completed" ? null : result.error;
  const delaySeconds = result.status === "queued" ? result.delaySeconds : null;
  await query(
    `update project_version_analyses
        set status = $4, report = $5::jsonb, error = $6,
            available_at = case when $7::integer is null then available_at else clock_timestamp() + $7 * interval '1 second' end,
            lease_until = null, claim_token = null
      where project_id = $1 and version = $2 and claim_token = $3
        and status = 'running' and lease_until > clock_timestamp()`,
    [job.project_id, job.version, job.claim_token, result.status, report, error, delaySeconds],
  );
}

function guardedRequest(job: AnalysisJob, request: typeof fetch, provider: AiProvider, apiKey: string, model: string): typeof fetch {
  return async (input, init) => {
    const { response } = await withTransaction(async (client) => {
      const active = await getActiveAiAssistant(client, "share");
      if (active.provider !== provider || active.apiKey !== apiKey || active.model !== model) {
        throw new VersionAnalysisError("AI 助手配置已更新，任务将重新排队", true);
      }
      // 使用与关闭分析相同的加锁顺序，直到请求发出才释放锁。
      const project = await client.query(
        "select id from projects where id = $1 and analysis_enabled and deleted_at is null for share",
        [job.project_id],
      );
      if (!project.rows.length) throw new VersionAnalysisError("版本分析任务已取消", false);

      const claim = await client.query(
        `select version from project_version_analyses
          where project_id = $1 and version = $2 and claim_token = $3
            and status = 'running' and lease_until > clock_timestamp()
          for share`,
        [job.project_id, job.version, job.claim_token],
      );
      if (!claim.rows.length) throw new VersionAnalysisError("版本分析任务已取消", false);

      // 包装 Promise，让数据库事务在等待服务商响应前提交。
      const response = request(input, init);
      void response.catch(() => undefined);
      return { response };
    });
    return response;
  };
}

async function runAnalysis(job: AnalysisJob, apiKey: string, request: typeof fetch, provider: AiProvider, model: string): Promise<AnalysisResult> {
  if (!job.before_path || !job.after_path) {
    return { status: "failed", error: "无法读取用于分析的原型版本文件" };
  }

  try {
    const dispatch = guardedRequest(job, request, provider, apiKey, model);
    const report = await generateVersionReport(job.before_path, job.after_path, apiKey, dispatch, provider, model);
    return { status: "completed", report };
  } catch (error) {
    if (!(error instanceof VersionAnalysisError)) {
      return { status: "failed", error: "版本分析失败，请重试" };
    }
    if (error.retryable && job.attempts < MAX_ATTEMPTS) {
      return { status: "queued", error: error.message, delaySeconds: RETRY_DELAY_SECONDS * 2 ** (job.attempts - 1) };
    }
    return { status: "failed", error: error.message };
  }
}

export async function processNextVersionAnalysis(
  apiKey: string,
  request: typeof fetch = fetch,
  provider: AiProvider = "deepseek",
  model = aiProviders[provider].defaultModel,
) {
  const key = apiKey.trim();
  if (!key) return false;

  const job = await claimNextAnalysis();
  if (!job) return false;
  if (job.status === "running") {
    await finishAnalysis(job, await runAnalysis(job, key, request, provider, model));
  }
  return true;
}

export function startVersionAnalysisWorker() {
  if (globalThis.__prototypeVersionAnalysisWorkerStarted) return;
  globalThis.__prototypeVersionAnalysisWorkerStarted = true;

  async function poll() {
    let delay = IDLE_POLL_MS;
    try {
      const { apiKey, provider, model } = await getActiveAiAssistant();
      if (apiKey && await processNextVersionAnalysis(apiKey, fetch, provider, model)) delay = 0;
    } catch {
      console.error("版本分析工作进程暂时无法访问任务队列");
      delay = ERROR_POLL_MS;
    }
    setTimeout(() => void poll(), delay).unref();
  }

  void poll();
}
