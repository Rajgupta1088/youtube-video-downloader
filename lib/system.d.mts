export function services(): { db: any; queue: any; redis: any };
export function hash(s: string | Buffer): string;
export function storage(
  id: string,
  part: string,
  data?: Buffer | null,
): Promise<Buffer>;
export function purge(id: string): Promise<void>;
export function retention(): Date;
