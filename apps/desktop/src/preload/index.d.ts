import type { WorkbenchApi } from "./index";

declare global {
  interface Window {
    chatdex: WorkbenchApi;
  }
}

export {};
