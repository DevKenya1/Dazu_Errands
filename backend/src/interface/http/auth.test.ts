import { afterEach, describe, expect, it } from "vitest";
import { createTestApp, type TestApp } from "../../testing/testApp";

let t: TestApp;
afterEach(async () => {
  await t.app.close();
});

const post = (url: string, payload: object) => t.app.inject({ method: "POST", url: `/api/v1${url}`, payload });

describe("DEMO_MODE", () => {
  it("returns the code in the response so testers can read it on screen", async () => {
    t = await createTestApp({ demoMode: true });
    const res = await post("/auth/otp/request", { phone: "0700000001" });
    const { demoCode } = res.json();
    expect(demoCode).toMatch(/^\d{6}$/);
    expect(t.sms.sent[0].message).toContain(demoCode); // it is the same code that was "texted"

    const login = await post("/auth/otp/verify", { phone: "0700000001", code: demoCode, name: "Demo Tester" });
    expect(login.statusCode).toBe(200);
    expect((await t.app.inject({ method: "GET", url: "/api/v1/health" })).json().demoMode).toBe(true);
  });

  it("never reveals the code when DEMO_MODE is off", async () => {
    t = await createTestApp({ demoMode: false });
    const res = await post("/auth/otp/request", { phone: "0700000001" });
    expect(res.json()).not.toHaveProperty("demoCode");
    expect(JSON.stringify(res.json())).not.toMatch(/\d{6}/);
    expect((await t.app.inject({ method: "GET", url: "/api/v1/health" })).json().demoMode).toBe(false);
  });
});

describe("signup", () => {
  it("a missing name does not use up the code: the same code works once the name is added", async () => {
    t = await createTestApp({ demoMode: true });
    const { demoCode } = (await post("/auth/otp/request", { phone: "0711000009" })).json();
    const first = await post("/auth/otp/verify", { phone: "0711000009", code: demoCode, role: "RUNNER" });
    expect(first.json().error.code).toBe("NAME_REQUIRED");
    const second = await post("/auth/otp/verify", { phone: "0711000009", code: demoCode, role: "RUNNER", name: "Peter Runner" });
    expect(second.statusCode).toBe(200);
    expect(second.json().user).toMatchObject({ role: "RUNNER", name: "Peter Runner" });
    // ...and now it is used up
    expect((await post("/auth/otp/verify", { phone: "0711000009", code: demoCode })).statusCode).toBe(400);
  });

  it("returns the role so the app can redirect: customer, runner, and an existing admin", async () => {
    t = await createTestApp({ demoMode: true });
    await t.insertUser({ id: "admin1", role: "ADMIN", name: "Dazu Admin", phone: "+254722000000" });
    const roles: string[] = [];
    for (const [phone, role] of [["0700000001", "CUSTOMER"], ["0711000001", "RUNNER"], ["0722000000", "CUSTOMER"]] as const) {
      const { demoCode } = (await post("/auth/otp/request", { phone })).json();
      const res = await post("/auth/otp/verify", { phone, code: demoCode, role, name: "Some Body" });
      roles.push(res.json().user.role);
    }
    expect(roles).toEqual(["CUSTOMER", "RUNNER", "ADMIN"]); // the admin's stored role wins over the requested one
  });
});
