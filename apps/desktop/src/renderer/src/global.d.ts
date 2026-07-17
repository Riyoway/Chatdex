import type { WorkbenchApi } from "../../preload/index";

declare module "*.png" {
  const src: string;
  export default src;
}

declare global {
  interface Window {
    chatdex: WorkbenchApi;
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }

  interface SpeechRecognitionConstructor {
    new (): SpeechRecognitionInstance;
  }

  interface SpeechRecognitionInstance {
    lang: string;
    interimResults: boolean;
    maxAlternatives: number;
    onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
    onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
    start(): void;
    stop(): void;
  }

  interface SpeechRecognitionResultEvent extends Event {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }

  interface SpeechRecognitionErrorEvent extends Event {
    error: string;
  }
}

export {};
