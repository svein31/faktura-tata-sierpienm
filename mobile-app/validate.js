export function captureLink(value) {
  return typeof value === "string" && /^https:\/\/fakturaprosto\.pl\/capture#[A-Za-z0-9_-]{43}$/.test(value)
    ? value
    : null;
}
