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
          <>找部门或协作团队的原型，打开 <Link href="/admin/projects">部门原型</Link>，按部门、名称或标签筛选。只看自己关注的项目时，勾选「我关注的」。</>,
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
