/** Everything the app shows is in Kenya shillings and Nairobi time, wherever the phone thinks it is. */
export const TIME_ZONE = "Africa/Nairobi";

export const formatKes = (n: number) => `KES ${n.toLocaleString("en-KE")}`;

export const formatTime = (iso: string | Date) =>
  new Date(iso).toLocaleTimeString("en-KE", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });

export const formatDateTime = (iso: string | Date) =>
  new Date(iso).toLocaleString("en-KE", { timeZone: TIME_ZONE, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export const formatDate = (iso: string | Date) =>
  new Date(iso).toLocaleDateString("en-KE", { timeZone: TIME_ZONE, day: "numeric", month: "short", year: "numeric" });

/** "3 min ago" style, good enough for a prototype. */
export function timeAgo(iso: string | Date, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return formatDateTime(iso);
}

export const ERRAND_LABELS: Record<string, string> = {
  PARCEL: "Parcel delivery",
  BUY_AND_DELIVER: "Buy and deliver",
  QUEUE_PAPERWORK: "Queue / paperwork",
  PICKUP_POINT: "Pickup point",
};

export const STATUS_LABELS: Record<string, string> = {
  REQUESTED: "Finding a runner",
  OFFERED: "Waiting for a runner to accept",
  ACCEPTED: "Runner on the way to pickup",
  AT_PICKUP: "Runner at pickup",
  PICKED_UP: "Item picked up",
  IN_TRANSIT: "On the way to you",
  AT_DROPOFF: "Runner has arrived",
  DELIVERED: "Delivered: please confirm",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  DISPUTED: "Under review",
  FAILED_REASSIGN: "No runner found",
};

/** Kenyan number for tel: links. */
export const telHref = (phone: string | null | undefined) => (phone ? `tel:${phone}` : undefined);
