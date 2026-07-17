// Minimal ambient types for the bits of `unzipper` we use (avoids a @types dep).
declare module "unzipper" {
  export interface CentralDirectoryFile {
    path: string;
    type: "File" | "Directory";
    uncompressedSize?: number;
    externalFileAttributes?: number;
    buffer(): Promise<Buffer>;
  }
  export const Open: {
    buffer(buffer: Buffer): Promise<{ files: CentralDirectoryFile[] }>;
  };
}
