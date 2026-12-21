import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  devIndicators: false,
  async headers() {
    return [
      {
        source: "/downloads/ZOONIE-1.0.0-Android.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="ZOONIE-1.0.0-Android.apk"' },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      },
      {
        source: "/downloads/ZOONIE-1.0.0-iOS.mobileconfig",
        headers: [
          { key: "Content-Type", value: "application/x-apple-aspen-config" },
          { key: "Content-Disposition", value: 'attachment; filename="ZOONIE-1.0.0-iOS.mobileconfig"' },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      },
      {
        source: "/downloads/ZOONIE-1.0.0-Windows-Setup.exe",
        headers: [
          { key: "Content-Type", value: "application/octet-stream" },
          { key: "Content-Disposition", value: 'attachment; filename="ZOONIE-1.0.0-Windows-Setup.exe"' },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      },
    ];
  },
  webpack: (config) => {
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      sharp$: false,
      "onnxruntime-node$": false,
    };
    return config;
  },
};

export default nextConfig;
