/// <reference types="vite/client" />

declare module 'onnxruntime-web' {
  export const env: {
    wasm: {
      wasmPaths?: string | Record<string, string>;
      numThreads?: number;
    };
  };
  export class Tensor {
    readonly data: Float32Array | Int32Array | Uint8Array;
    readonly dims: readonly number[];
    constructor(type: string, data: Float32Array, dims: readonly number[]);
  }
  export class InferenceSession {
    static create(
      path: string,
      options?: { executionProviders?: string[] }
    ): Promise<InferenceSession>;
    run(feeds: Record<string, Tensor>): Promise<Record<string, Tensor>>;
  }
}
