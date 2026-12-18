import { devices, expect, test, type Page } from "@playwright/test";

/**
 * The whole story in a real browser, on phone-sized screens:
 *   a customer requests an errand and pays (demo M-Pesa panel) -> a runner goes online, accepts and delivers with the
 *   receiver PIN and photo proof -> the customer confirms and rates -> an admin sees it all.
 * Three separate browser sessions (customer, runner, admin), exactly as three people on three phones.
 */

const NAIROBI_CENTRE = { latitude: -1.2864, longitude: 36.8172 };
const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);
const mobile = { ...devices["Pixel 7"], locale: "en-KE", timezoneId: "Africa/Nairobi" };

/** Sign in with a phone number through the real screens, using the demo code shown on screen. */
async function signIn(page: Page, phone: string, signup?: { name: string }) {
  await page.goto("/login");
  if (signup) {
    await page.getByRole("button", { name: "I'm new" }).click();
    await page.getByPlaceholder("e.g. Wanjiku Kamau").fill(signup.name);
  }
  await page.getByPlaceholder("0712 345 678").fill(phone);
  await page.getByRole("button", { name: "Send me a code" }).click();
  await page.getByRole("button", { name: "Fill it in" }).click(); // the demo-mode code box
  await page.getByRole("button", { name: "Continue" }).click();
}

test("customer requests, runner delivers with the PIN, admin watches", async ({ browser }) => {
  const customerCtx = await browser.newContext(mobile);
  const runnerCtx = await browser.newContext({ ...mobile, permissions: ["geolocation"], geolocation: NAIROBI_CENTRE });
  const adminCtx = await browser.newContext(mobile);
  const customer = await customerCtx.newPage();
  const runner = await runnerCtx.newPage();
  const admin = await adminCtx.newPage();
  const customerPhone = "07" + String(Math.floor(10_000_000 + Math.random() * 89_999_999));

  // ---- 1. A seeded tier 3 runner signs in and goes online
  await signIn(runner, "0711000001");
  await runner.waitForURL("**/runner");
  await expect(runner.getByText("Tier 3")).toBeVisible();
  await runner.getByRole("switch", { name: "Online" }).click();
  await expect(runner.getByText("You are online")).toBeVisible();

  // ---- 2. A new customer signs up, builds an errand with two map pins, and "pays with M-Pesa"
  await signIn(customer, customerPhone, { name: "E2E Customer" });
  await customer.waitForURL("**/customer");
  await customer.getByRole("link", { name: /Request an errand/ }).click();
  await customer.getByPlaceholder("e.g. Deliver my documents to the office").fill("Documents to CBD");
  await customer.getByPlaceholder("e.g. Laptop in a black bag").fill("A4 envelope");
  const maps = customer.locator(".leaflet-container");
  await expect(maps.first()).toBeVisible();
  await customer.waitForTimeout(1500); // let Leaflet finish loading
  await maps.nth(0).click({ position: { x: 150, y: 110 } });
  await customer.getByPlaceholder("e.g. Opposite Sarit Centre, green gate").fill("Opposite Sarit Centre");
  await maps.nth(1).scrollIntoViewIfNeeded();
  await maps.nth(1).click({ position: { x: 220, y: 60 } });
  await customer.getByPlaceholder("e.g. Kencom House, 3rd floor reception").fill("Kencom House, 3rd floor");
  await customer.locator('input[placeholder="0712 345 678"]').fill("0722000222");
  await expect(customer.getByText(/^KES \d+/).first()).toBeVisible(); // the price quote
  await customer.getByRole("button", { name: "Pay with M-Pesa" }).click();
  await expect(customer.getByText("Check your phone")).toBeVisible();
  await expect(customer.getByText("Demo panel")).toBeVisible();
  await customer.getByRole("button", { name: "Approve payment" }).click();

  // ---- 3. The customer's tracking page shows the PIN and waits for a runner
  await customer.waitForURL("**/customer/jobs/**");
  const pinBox = customer.locator('[aria-label^="Delivery PIN"]');
  await expect(pinBox).toBeVisible();
  const pin = (await pinBox.innerText()).trim();
  expect(pin).toMatch(/^\d{4}$/);
  const jobId = customer.url().split("/").pop()!;
  expect(jobId.length).toBeGreaterThan(10);

  // ---- 4. The runner receives the offer and accepts; the customer's page follows live
  await expect(runner.getByText("New job offer")).toBeVisible({ timeout: 30_000 });
  await runner.getByRole("button", { name: "Accept" }).click();
  await runner.waitForURL("**/runner/jobs/**");
  await expect(customer.getByText("Runner on the way to pickup").first()).toBeVisible({ timeout: 20_000 });
  await expect(customer.getByText("Kevin Njoroge")).toBeVisible();
  await expect(customer.getByText("Tier 3 · Fully verified")).toBeVisible();

  // ---- 5. The admin sees the live job, with the runner on it
  await signIn(admin, "0722000000");
  await admin.waitForURL("**/admin");
  await admin.goto("/admin/jobs");
  await expect(admin.getByText("Documents to CBD")).toBeVisible();
  await expect(admin.getByText("Kevin Njoroge").first()).toBeVisible();

  // ---- 6. The runner works through the steps; photos are required, then the PIN
  await runner.getByRole("button", { name: "I've arrived at pickup" }).click();
  const pickedUp = runner.getByRole("button", { name: "Item picked up" });
  await expect(pickedUp).toBeDisabled(); // no photo yet
  await runner.locator('input[type="file"]').setInputFiles({ name: "pickup.jpg", mimeType: "image/jpeg", buffer: JPEG });
  await expect(runner.getByText("Your pickup photo")).toBeVisible();
  await pickedUp.click();
  await runner.getByRole("button", { name: "Start delivery" }).click();
  await runner.getByRole("button", { name: "I've arrived at drop-off" }).click();
  await runner.locator('input[type="file"]').setInputFiles({ name: "dropoff.jpg", mimeType: "image/jpeg", buffer: JPEG });
  await expect(runner.getByText("Your drop-off photo")).toBeVisible();
  const wrongPin = pin === "0000" ? "1111" : "0000";
  await runner.getByLabel("Delivery PIN").fill(wrongPin);
  await runner.getByRole("button", { name: "Confirm delivery" }).click();
  await expect(runner.getByText(/Wrong PIN/)).toBeVisible(); // a wrong PIN is refused
  await runner.getByLabel("Delivery PIN").fill(pin);
  await runner.getByRole("button", { name: "Confirm delivery" }).click();
  await expect(runner.getByText("Delivered.", { exact: false }).first()).toBeVisible();

  // ---- 7. The customer confirms, rates, and the runner is paid
  await expect(customer.getByRole("button", { name: "Confirm delivery and pay runner" })).toBeVisible({ timeout: 20_000 });
  await expect(customer.getByText("Photo proof")).toBeVisible();
  await customer.getByRole("button", { name: "Confirm delivery and pay runner" }).click();
  await customer.getByRole("radio", { name: "5 stars" }).click();
  await customer.getByRole("button", { name: "Submit rating" }).click();
  await expect(customer.getByText("Your rating")).toBeVisible();

  await runner.goto("/runner/earnings");
  await expect(runner.getByText("Total earned")).toBeVisible();
  await expect(runner.getByText("Documents to CBD")).toBeVisible();

  // ---- 8. The admin no longer sees it as live, and the safety page loads
  await admin.goto("/admin/jobs");
  await expect(admin.getByRole("heading", { name: "Live jobs" })).toBeVisible();
  await expect(admin.getByText("Documents to CBD")).toHaveCount(0);
  await admin.goto("/admin/safety");
  await expect(admin.getByText("No open alerts.")).toBeVisible();

  await Promise.all([customerCtx.close(), runnerCtx.close(), adminCtx.close()]);
});
