import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
  },
  // @imgly/background-removal loads ONNX Runtime Web + a model bundle. It's a
  // pure client-side dep so we mark it external for the server bundle.
  serverExternalPackages: ["@imgly/background-removal"],
};

export default nextConfig;
