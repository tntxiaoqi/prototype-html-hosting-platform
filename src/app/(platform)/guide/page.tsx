import Image from "next/image";
import { ArrowDownRight, ArrowUpRight, MessageSquareText, Search, Upload } from "lucide-react";
import { PagePanel } from "@/components/page-panel";
import { withBasePath } from "@/lib/app-path";
import { requireUser } from "@/lib/auth";
import { adminGuideChapter, guideChapters, type GuideScreenshot } from "./guide-content";
import styles from "./guide.module.css";

const firstTasks = [
  { href: "#find-prototypes", label: "找到要看的原型", detail: "从自己、部门或公开广场找项目", icon: Search },
  { href: "#leave-feedback", label: "给原型留反馈", detail: "圈选页面内容，@ 同事一起确认", icon: MessageSquareText },
  { href: "#upload-and-update", label: "发布自己的原型", detail: "上传文件，再按需开启分享", icon: Upload },
];

function Screenshot({ file, width, height, alt, caption }: GuideScreenshot) {
  const src = withBasePath(`/guide-images/${file}`);
  return (
    <figure className={styles.figure}>
      <a href={src} target="_blank" rel="noopener" className={styles.figureLink} aria-label={`查看原图 · ${caption}`}>
        <Image src={src} width={width} height={height} alt={alt} unoptimized />
        <span className={styles.figureCaption}>
          <span>{caption}</span>
          <span className={styles.original}>查看原图 <ArrowUpRight size={14} aria-hidden="true" /></span>
        </span>
      </a>
    </figure>
  );
}

export default async function UsageGuidePage() {
  const user = await requireUser();
  const chapters = user.role === "user" ? guideChapters : [...guideChapters, adminGuideChapter(user.role)];

  return (
    <PagePanel title="使用文档" bodyClassName={styles.scrollArea}>
      <div className={styles.guide}>
        <section className={styles.quickStart} aria-labelledby="guide-start">
          <h2 id="guide-start">新手入门</h2>
          <div className={styles.tasks}>
            {firstTasks.map(({ href, label, detail, icon: Icon }) => (
              <a key={href} href={href} className={styles.task}>
                <span className={styles.taskIcon}><Icon size={17} aria-hidden="true" /></span>
                <span><strong>{label}</strong><span className={styles.taskDetail}>{detail}</span></span>
                <ArrowDownRight className={styles.taskArrow} size={16} aria-hidden="true" />
              </a>
            ))}
          </div>
        </section>

        <div className={styles.layout}>
          <nav className={styles.contents} aria-label="文档目录">
            <h2>文档目录</h2>
            <ul>
              {chapters.map(({ id, title }) => <li key={id}><a href={`#${id}`}>{title}</a></li>)}
            </ul>
          </nav>

          <div className={styles.chapters}>
            {chapters.map(({ id, title, topics }) => (
              <section key={id} id={id} className={styles.chapter} aria-labelledby={`${id}-title`}>
                <h2 id={`${id}-title`}>{title}</h2>
                {topics.map(({ id: topicId, title: topicTitle, steps, screenshot }) => (
                  <div key={topicTitle} id={topicId} className={styles.topic}>
                    <h3>{topicTitle}</h3>
                    {steps.length === 1 ? <p>{steps[0]}</p> : (
                      <ol>{steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
                    )}
                    <Screenshot {...screenshot} />
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>
      </div>
    </PagePanel>
  );
}
