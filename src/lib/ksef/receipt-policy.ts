import { XMLParser, XMLValidator } from "fast-xml-parser";

const ns = "http://ksef.mf.gov.pl/auth/token/2.0";
export function challengeXml(nip: string, challenge: string) {
  if (!/^\d{10}$/.test(nip) || !/^\d{8}-CR-[A-F0-9]{10}-[A-F0-9]{10}-[A-F0-9]{2}$/.test(challenge))
    throw Error("Nieprawidłowe wyzwanie.");
  return (
    '<?xml version="1.0" encoding="UTF-8"?><AuthTokenRequest xmlns="' +
    ns +
    '"><Challenge>' +
    challenge +
    "</Challenge><ContextIdentifier><Nip>" +
    nip +
    "</Nip></ContextIdentifier><SubjectIdentifierType>certificateSubject</SubjectIdentifierType></AuthTokenRequest>"
  );
}

// Verify the requested context before forwarding. Only MF authenticates the signature.
export function signedRequest(xml: string, nip: string, challenge: string) {
  try {
    challengeXml(nip, challenge);
    if (xml.length > 150000 || /<!|PRIVATE KEY/i.test(xml) || XMLValidator.validate(xml) !== true) return false;
    const parsed = new XMLParser({
      processEntities: false,
      removeNSPrefix: true,
      parseTagValue: false,
      maxNestedTags: 40,
    }).parse(xml);
    const r = parsed.AuthTokenRequest;
    return (
      Object.keys(parsed).every((k) => k === "AuthTokenRequest" || k === "?xml") &&
      Object.keys(r).sort().join() === "Challenge,ContextIdentifier,Signature,SubjectIdentifierType" &&
      r.Challenge === challenge &&
      r.ContextIdentifier.Nip === nip &&
      Object.keys(r.ContextIdentifier).length === 1 &&
      r.SubjectIdentifierType === "certificateSubject" &&
      typeof r.Signature?.SignatureValue === "string" &&
      !!r.Signature.SignatureValue &&
      !!r.Signature.SignedInfo &&
      /\bQualifyingProperties\b/.test(xml)
    );
  } catch {
    return false;
  }
}

export function receiptRange(cursor: Date | null, now: Date) {
  const day = 86400000;
  const from = new Date(cursor ? cursor.getTime() - 300000 : now.getTime() - 30 * day);
  return { from, to: new Date(Math.min(now.getTime(), from.getTime() + 30 * day)) };
}
