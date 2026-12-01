export function PagePanel({
  title,
  actions,
  children,
  bodyClassName,
}: {
  title: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  bodyClassName?: string;
}) {
  return (
    <section className="page-panel">
      <header className="page-panel-header">
        <h1 className="page-panel-title">{title}</h1>
        {actions ? <div className="page-panel-actions">{actions}</div> : null}
      </header>
      <div className={bodyClassName ? `page-panel-body ${bodyClassName}` : "page-panel-body"}>{children}</div>
    </section>
  );
}
