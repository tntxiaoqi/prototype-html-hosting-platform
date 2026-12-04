export interface DocumentShareSettings {
  enabled: boolean;
  expiresAt: string | null;
  password: string;
  url: string | null;
}

export function documentSharePath(code: string) {
  return "/share/documents/" + code + "/";
}
