"use client";

import { removeBackground } from "@imgly/background-removal";

export interface RemoveBgProgress {
  key: string;
  current: number;
  total: number;
  ratio: number; // 0..1 rollup
}

export async function removeBg(
  input: Blob | string,
  onProgress?: (p: RemoveBgProgress) => void
): Promise<Blob> {
  // The library reports both model-download progress and inference progress.
  // We roll it into a single 0..1 ratio for the loader UI.
  return removeBackground(input, {
    progress: (key, current, total) => {
      const ratio = total > 0 ? current / total : 0;
      onProgress?.({ key, current, total, ratio });
    },
    output: { format: "image/png" },
  });
}
