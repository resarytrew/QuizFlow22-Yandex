import { api } from "./apiClient";

export async function chatCompletion(
  model: string,
  prompt: string,
  expectJson: boolean = false,
  signal?: AbortSignal,
): Promise<string> {
  const payload = {
    model,
    prompt,
    type: expectJson ? 'json' as const : 'text' as const,
    expectJson,
  };

  const result = await api.aiProxy(payload, signal);
  return result.result;
}

export async function chatCompletionStream(
  model: string,
  prompt: string,
  callbacks: {
    onToken?: (token: string) => void;
    onError?: (err: unknown) => void;
  },
  options?: {
    expectJson?: boolean;
    signal?: AbortSignal;
    temperature?: number;
  },
): Promise<string> {
  try {
    const full = await chatCompletion(model, prompt, options?.expectJson ?? false, options?.signal);
    callbacks.onToken?.(full);
    return full;
  } catch (err) {
    callbacks.onError?.(err);
    throw err;
  }
}
