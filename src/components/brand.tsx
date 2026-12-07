import Image from "next/image";
import { withBasePath } from "@/lib/app-path";
import { platformLogoPath } from "@/lib/brand";

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? "app-brand" : "auth-logo"}>
      <span className={compact ? "app-brand-mark" : "auth-logo-mark"}>
        <Image src={withBasePath(platformLogoPath)} alt="" width={40} height={40} unoptimized />
      </span>
      <span className={compact ? "app-brand-title" : "auth-logo-title"}>
        氧屋产品托管平台
      </span>
    </div>
  );
}
