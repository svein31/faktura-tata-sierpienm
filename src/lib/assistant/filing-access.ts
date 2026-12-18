import "server-only";
import { createHmac } from "node:crypto";
import { mfLiveFingerprint } from "./jpk-mf";

// Only call after companyAccess has verified both the owner role and company.userId.
// The build marker is public. Read key material exclusively at runtime on the server.
export function allOwnersEnabled() {
  const key = process.env.FP_MF_ALL_OWNERS_KEY;
  return (
    process.env.APP_MF_PRODUCTION === "yes" &&
    (!process.env.CONTEXT || process.env.CONTEXT === "production") &&
    typeof key === "string" &&
    /^[a-f0-9]{64}$/.test(key) &&
    !/^([a-f0-9])\1{63}$/.test(key)
  );
}

export function filingEntry(company: string, owner: string, raw = process.env.FP_EDEKLARACJE) {
  if (!/^[a-f0-9]{24}$/i.test(company) || !/^[a-f0-9]{24}$/i.test(owner)) return;
  const overrides = JSON.parse(raw ?? "{}");
  if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) return;
  // Never fall through to a production grant on a disabled, malformed or stale owner override.
  if (Object.hasOwn(overrides, company)) {
    const item = overrides[company];
    if (item?.ownerId !== owner) return;
    return item;
  }
  if (!allOwnersEnabled()) return;
  const key = Buffer.from(process.env.FP_MF_ALL_OWNERS_KEY!, "hex");
  return {
    ownerId: owner,
    mode: "live",
    submit: true,
    jpkSubmit: true,
    jpkCertificate: "MF-2025",
    jpkFingerprint: mfLiveFingerprint,
    jpkKey: createHmac("sha256", key).update(JSON.stringify(["mf:jpk:live:v1", company, owner])).digest("hex"),
  };
}
