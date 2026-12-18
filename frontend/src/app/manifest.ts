import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Dazu Errands",
    short_name: "Dazu",
    description: "Trusted errands and deliveries in Nairobi.",
    id: "/",
    lang: "en-KE",
    categories: ["business", "lifestyle", "shopping"],
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#0f766e",
    shortcuts: [
      { name: "New errand", short_name: "New", url: "/customer/new" },
      { name: "My errands", short_name: "Errands", url: "/customer/jobs" },
    ],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
