import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Profile photos: originals up to 2 MB (checked again in the action) plus form overhead.
    serverActions: { bodySizeLimit: "3mb" },
  },
  // The Events and Announcements modules are retired (their database records are kept):
  // old links and bookmarks land on the dashboard / assistant home instead.
  async redirects() {
    return [
      { source: "/admin/events", destination: "/admin", permanent: false },
      { source: "/admin/events/:path*", destination: "/admin", permanent: false },
      { source: "/app/events", destination: "/app", permanent: false },
      { source: "/admin/announcements", destination: "/admin", permanent: false },
      { source: "/admin/announcements/:path*", destination: "/admin", permanent: false },
      { source: "/app/announcements", destination: "/app", permanent: false },
      { source: "/app/announcements/:path*", destination: "/app", permanent: false },
      // How It Works lives on the public landing page; the in-app page was removed.
      { source: "/app/how-it-works", destination: "/#how-it-works", permanent: false },
    ];
  },
};

export default nextConfig;
