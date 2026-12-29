import Link from "next/link";
import type { ReactNode } from "react";
import type { UserRole } from "@/lib/types";

export type GuideScreenshot = {
  file: string;
  width: number;
  height: number;
  alt: string;
  caption: string;
};

type GuideTopic = {
  id?: string;
  title: string;
  steps: ReactNode[];
  screenshot: GuideScreenshot;
};

export type GuideChapter = {
  id: string;
  title: string;
  topics: GuideTopic[];
};

export const guideChapters: GuideChapter[] = [
  {
    id: "find-prototypes",
    title: "找到原型",
    topics: [
      {
        title: "按原型的归属选择入口",
        steps: [
          <>找自己发布的原型，打开 <Link href="/projects">我的原型</Link>。可以用分组整理不同项目。</>,
          <>打开 <Link href="/admin/projects">部门原型</Link>，按部门、名称或标签查找全公司的原型。勾选「仅看有权限的」或「我关注的」缩小范围。登录用户都能看到首页截图，请在上传前检查截图中的信息。</>,
          <>需要访问未授权的原型时，按<a href="#cross-department-access">跨部门协作授权</a>的步骤提交申请。</>,
          <>浏览其他团队公开的原型，打开 <Link href="/square">公开广场</Link>，按业务分类查找。点击原型封面即可打开预览。</>,
        ],
        screenshot: {
          file: "find-prototypes.png", width: 1092, height: 466,
          alt: "部门原型列表，工具栏包含搜索框、我关注的和标签筛选",
          caption: "在部门原型中搜索和筛选",
        },
      },
    ],
  },
  {
    id: "cross-department-access",
    title: "跨部门协作授权",
    topics: [
      {
        title: "查找原型并提交申请",
        steps: [
          <>打开 <Link href="/admin/projects">部门原型</Link>，按名称或部门查找。找不到目标时，检查是否勾选了「仅看有权限的」或「我关注的」。有部门协作权限的成员可直接打开原型。</>,
          "未授权时可以看到首页截图。点击原型名称、封面或「申请查看」，核对原型和上传者，按需填写申请理由，再点「提交申请」。",
          "提交后入口变为「申请中」。点击它，再点「查看申请详情」即可跟进进度。等待审批期间，同一原型只接受一条待审批申请。",
        ],
        screenshot: {
          file: "cross-department-request.png", width: 480, height: 426,
          alt: "申请查看弹窗显示上传者、申请人、选填的申请理由和提交按钮",
          caption: "填写协作用途并提交申请",
        },
      },
      {
        title: "接收通知并审批",
        steps: [
          <>上传者和负责该原型所属部门的管理员会收到申请。打开 <Link href="/notifications">站内信</Link>，点「查看申请」。也可以从原型操作栏点「授权」，打开「授权管理」的「待审批」页签。没有可用的上传者或部门管理员时，由超级管理员接收。</>,
          "核对申请人、所在部门和申请理由后点「同意」，或点「拒绝」、按需填写原因，再点「确认拒绝」。多人收到同一申请时，第一位审批人的决定生效。",
          "通过、拒绝和撤销都会通过站内信通知申请人。平台已配置钉钉且账号已绑定时，审批人和申请人也会收到对应的钉钉工作通知。",
        ],
        screenshot: {
          file: "cross-department-review.png", width: 286, height: 261,
          alt: "待审批详情显示申请者、所在部门、协作理由和拒绝与同意按钮",
          caption: "核对协作申请并作出审批决定",
        },
      },
      {
        title: "获批后协作、撤销和重新申请",
        steps: [
          "申请通过后，从站内信的「查看申请」进入详情，点「打开原型」，也可以返回「部门原型」直接进入。个人授权对这一个原型长期有效，可查看当前和历史版本、协作文档、下载原型、设置原型分享和追加标签。启用团队标注后也可添加批注。",
          "更新原型文件、公开原型、删除原型和管理授权，仍由上传者或有管理权限的管理员操作。",
          "管理者可打开「授权管理 → 已授权」，找到成员，点「撤销授权」并确认。撤销只收回个人授权，成员已有的部门权限仍然有效。",
          "被拒绝后可在申请详情查看已填写的拒绝原因，回到「部门原型」点「重新申请」。个人授权被撤销后，如果仍需访问且没有部门权限，可再次点「申请查看」。",
        ],
        screenshot: {
          file: "cross-department-grants.png", width: 480, height: 374,
          alt: "授权管理的已授权页签显示成员、审批记录和撤销授权按钮",
          caption: "查看已授权成员和撤销入口",
        },
      },
    ],
  },
  {
    id: "upload-and-update",
    title: "上传与更新",
    topics: [
      {
        title: "第一次发布原型",
        steps: [
          <>进入 <Link href="/projects">我的原型</Link>，点击「上传原型」。请选择单个 HTML、ZIP、RAR 或项目文件夹。</>,
          "如果使用 Axure 或其他工具导出多文件原型，请上传完整目录或压缩包，保留页面依赖的图片和脚本。目录或包的根首页可以用 index.html 或 preview.html。",
          "确认名称和所属分组后，点击「确认上传」。上传完成后打开原型，检查页面跳转和交互。",
        ],
        screenshot: {
          file: "upload-prototype.png", width: 520, height: 652,
          alt: "上传原型弹窗，包含原型名称、文件选择、所属分组和确认上传",
          caption: "选择上传文件和所属分组",
        },
      },
      {
        title: "发布新版本，回看改动",
        steps: [
          "在原型操作栏点「更新」，选择新文件并点击「确认更新」。旧文件仍可在「版本历史」预览，并继续占用存储空间。",
          "打开「版本历史」，选择要查看的版本，点该版本旁的预览图标。已完成的 AI 变更报告会显示在右侧，可用它核对本次修改的页面和交互。",
        ],
        screenshot: {
          file: "version-history.png", width: 1092, height: 482,
          alt: "版本历史页面，左侧列出原型版本，右侧显示 AI 变更报告",
          caption: "选择历史版本或查看变更报告",
        },
      },
    ],
  },
  {
    id: "share-and-review",
    title: "分享与评审",
    topics: [
      {
        title: "把原型给同事或外部评审人看",
        steps: [
          "需要让其他部门长期参与时，在有管理权限的原型上点「编辑」，添加协作部门。希望全体已登录成员都能浏览时，可以使用「公开」发布到公开广场。",
          "需要把原型发给外部评审人时，点「分享」，开启分享链接，按需设置访问密码和截止时间，然后点击「保存分享设置」。",
          "保存后点「复制分享信息」，把链接和所需的访问信息发给对方。评审完成后，可以关闭分享链接。",
        ],
        screenshot: {
          file: "share-prototype.png", width: 520, height: 508,
          alt: "原型分享设置弹窗，显示分享开关、截止时间和访问密码",
          caption: "设置分享密码和截止时间",
        },
      },
      {
        id: "leave-feedback",
        title: "在原型上留下反馈",
        steps: [
          "启用团队标注后，从「我的原型」「部门原型」或「版本历史」打开原型，点击右下角的标注工具。点选元素或拖动框选区域后，填写「修改意见」，也可添加截图。",
          "需要同事确认时，在意见里输入 @，按姓名或账号搜索，再从候选列表选中对方。可以选多人，点击「添加」或「保存」后发送提醒。",
        ],
        screenshot: {
          file: "team-annotation.png", width: 1060, height: 690,
          alt: "请假审批原型，提交按钮旁的标注表单显示 @ 人员候选",
          caption: "直接在原型页面上标注并选择要提醒的同事",
        },
      },
      {
        title: "从通知回到评审现场",
        steps: [
          <>被 @ 后，打开右上角 <Link href="/notifications">站内信</Link>，在「你在批注中被提及」消息上点「查看批注」，即可定位到原型版本和对应批注。打开批注需要具备原型访问权限。</>,
          "在评审页打开「本页标注」可回看意见，点击图片可查看大图。作者可以编辑或删除自己的批注。需要汇总反馈时，可复制或导出文字标注。",
        ],
        screenshot: {
          file: "mention-notification.png", width: 760, height: 197,
          alt: "站内信中的批注提醒及查看批注按钮",
          caption: "从站内信打开对应批注",
        },
      },
    ],
  },
  {
    id: "project-locking",
    title: "负责人和开发版本",
    topics: [
      {
        title: "配置负责人并建立开发基线",
        steps: [
          "原型上传人或部门管理员在「我的原型」或「部门原型」的原型操作栏点击「负责人」。弹窗会显示当前负责人，未配置时默认预选上传人。",
          "点击「添加负责人」后会打开独立选择弹窗，在左侧选择部门，在右侧搜索并多选员工，点「完成添加」返回负责人列表，再点「保存负责人」提交。人员较多时部门和员工列表可以分别滚动查看。首次保存负责人时，当前最新版本自动成为开发基线。",
          "之后上传的新版本可以继续用于更新原型，但展示内容保持开发基线。负责人配置入口在原型列表，版本历史页只处理锁定、确认和更换开发版本。",
          <>负责人可以在 <Link href="/profile">个人中心</Link> 绑定钉钉。站内信始终可用，已绑定钉钉的负责人还会收到工作通知。</>,
        ],
        screenshot: {
          file: "find-prototypes.png", width: 1092, height: 466,
          alt: "原型操作栏中的负责人设置入口",
          caption: "从原型列表打开负责人设置",
        },
      },
      {
        title: "锁定或更换开发版本",
        steps: [
          "负责人或部门管理员在版本列表中选择目标版本，点击「申请锁定」或「申请更换」。新的申请会自动取消之前未完成的申请。",
          "除申请人外的待确认负责人会在站内信收到确认通知。申请人自动视为已确认。登录后有待处理通知时会弹窗提示，可以一次勾选多条请求批量确认，也可以稍后处理。",
          "其他负责人可以确认或拒绝。任一负责人拒绝后，本次请求失败并通知相关人员。所有待确认负责人完成确认后，目标版本成为开发版本，并通过站内信和已绑定钉钉的工作通知告知大家。",
        ],
        screenshot: {
          file: "version-history.png", width: 1092, height: 482,
          alt: "版本历史页面显示目标版本和负责人确认状态",
          caption: "查看确认进度并处理开发版本请求",
        },
      },
    ],
  },
  {
    id: "project-documents",
    title: "管理项目文档",
    topics: [
      {
        title: "把需求、设计图和验收说明放在原型旁边",
        steps: [
          "在原型操作栏点「文档」。需要边写边改的说明用 Markdown，已有网页排版用 HTML，需要按顺序展示的截图用多图，已有外部材料可保存为链接文档。",
          "在左侧选择文档。修改已有文档后点「保存为新版本」，需要回看时打开该文档的「版本历史」。",
          "要单独发出一份文档时，点击文档页的「分享」，开启只读链接，按需设置密码和截止时间。相同链接会显示文档当前版本。",
        ],
        screenshot: {
          file: "project-documents.png", width: 1124, height: 620,
          alt: "文档工作区，左侧为文档列表，右侧为正文、版本历史和分享入口",
          caption: "在同一原型下浏览说明、截图和链接",
        },
      },
    ],
  },
  {
    id: "templates-and-trash",
    title: "复用模板与恢复原型",
    topics: [
      {
        title: "用现有模板搭建同类原型",
        steps: [
          <>打开 <Link href="/templates">模板广场</Link>，按名称搜索，点击模板封面在线预览。找到合适的模板后，点击「下载」保存到本地。</>,
        ],
        screenshot: {
          file: "template-square.png", width: 1092, height: 472,
          alt: "模板广场中的审批流程模板卡片与下载按钮",
          caption: "预览和下载可复用的模板",
        },
      },
      {
        title: "找回误删的原型",
        steps: [
          <>打开 <Link href="/projects/trash">回收站</Link>，按原型名称、删除人和时间核对记录，有权限时点击「恢复」。</>,
          "恢复后可继续查看原型、历史版本和关联文档。原有链接重新按分享设置生效，带密码的链接需要重新验证。",
        ],
        screenshot: {
          file: "project-trash.png", width: 1092, height: 185,
          alt: "回收站中的原型名称、删除时间、删除人和恢复按钮",
          caption: "核对删除记录后恢复原型",
        },
      },
    ],
  },
  {
    id: "account-and-mcp",
    title: "登录、通知与 MCP",
    topics: [
      {
        title: "绑定钉钉，跟进项目更新",
        steps: [
          <>进入 <Link href="/profile">个人中心</Link>，在「钉钉通知」完成账号绑定。平台配置钉钉后，已绑定的成员可以接收工作通知。</>,
          "在原型操作栏点击关注图标，后续发布新版本时可收到提醒。团队批注中被 @ 后，可在站内信查看对应通知。",
          "平台启用钉钉扫码登录后，已绑定的成员可从登录页扫码进入。首次扫码开户时按页面提示确认用户名和部门。已有账号的成员可以先用原账号登录并绑定钉钉。",
          <>在 Codex 或 Cursor 里查找原型、读取历史或发布工作区文件时，打开 <Link href="/mcp#mcp-guide">MCP 接入 → 使用说明</Link>。平台启用 MCP 后，可按接入页步骤获取配置，并使用现有示例。</>,
        ],
        screenshot: {
          file: "profile-dingtalk.png", width: 760, height: 456,
          alt: "个人中心中的钉钉通知和账号绑定区域",
          caption: "在个人中心查看钉钉绑定状态",
        },
      },
    ],
  },
];

export function adminGuideChapter(role: Exclude<UserRole, "user">): GuideChapter {
  const steps: ReactNode[] = [
    <>到 <Link href="/admin/organization">部门人员</Link> 管理团队成员、部门和存储配额。在「人员设置」添加额外部门，可为跨团队成员开通相应访问范围。</>,
    <>到 <Link href="/templates">模板广场</Link> 上传、编辑或更新模板，到 <Link href="/admin/analytics">平台数据</Link> 查看使用情况。</>,
  ];

  if (role === "super_admin") {
    steps.push(
      <>到 <Link href="/admin/invitations">邀请码</Link> 管理注册入口，到 <Link href="/admin/categories">业务分类</Link> 维护公开广场的分类。</>,
      <>到 <Link href="/admin/system-settings?tab=dingtalk">钉钉配置</Link> 管理登录和通知，到 <Link href="/admin/system-settings">AI 助手配置</Link> 管理原型变更分析所用的服务和模型。</>,
    );
  }

  return {
    id: "admin",
    title: "管理员速查",
    topics: [{
      title: "管理团队与平台配置",
      steps,
      screenshot: {
        file: "organization.png", width: 814, height: 270,
        alt: "部门人员列表中的部门、角色和钉钉绑定状态",
        caption: "在部门人员中查看账号状态和部门权限",
      },
    }],
  };
}
