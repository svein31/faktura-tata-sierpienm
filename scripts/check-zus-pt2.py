"""Offline smoke test. Optionally pass the public DER encryption certificate from the PT2 site."""
import base64
import hashlib
import io
import subprocess
import sys
import tempfile
import zipfile
from email import policy
from email.parser import BytesParser
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
from xml.etree import ElementTree as ET

import zus_pt2 as z


def bundle(xml, signature):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("mimetype", z.MIME)
        archive.writestr("DRA.xml", xml)
        archive.writestr("META-INF/signature.p7s", signature)
    return stream.getvalue()


def check(tmp):
    test = TestCase()
    subprocess.run(["node", "scripts/tax-fixtures.cjs", tmp], check=True)
    xml = (tmp / "kedu-full-skala.xml").read_bytes()
    key, cert = tmp / "key.pem", tmp / "cert.pem"
    z.openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key,
              "-out", cert, "-days", "1", "-subj", "/CN=Offline Test")
    der = z.openssl("x509", "-in", cert, "-outform", "DER")

    def sign(data):
        return z.openssl("cms", "-sign", "-binary", "-outform", "DER", "-cades", "-signer", cert,
                         "-inkey", key, "-md", "sha256", data=data)

    signature = sign(xml)
    payload = bundle(xml, signature)
    test.assertRaises(ValueError, z.test_envelope, payload, cert, der)
    with patch.object(z, "CERT_SHA256", hashlib.sha256(der).hexdigest()):
        test.assertRaises(ValueError, z.test_envelope, bundle(xml + b" ", signature), cert, der)
        test.assertRaises(subprocess.CalledProcessError, z.test_envelope, bundle(xml, sign(xml + b" ")), cert, der)
        encrypted = z.test_envelope(payload, cert, der)
        test.assertEqual(z.openssl("cms", "-decrypt", "-binary", "-inform", "DER", "-recip", cert,
                                  "-inkey", key, data=encrypted), payload)
    if len(sys.argv) > 1:
        encrypted = z.test_envelope(payload, cert, Path(sys.argv[1]).read_bytes())
        print("PASS PT2 public encryption certificate")
    content_type, data, digest = z.mtom(encrypted, "A & B")
    email = BytesParser(policy=policy.default).parsebytes(b"Content-Type: " + content_type.encode() + b"\r\n\r\n" + data)
    soap, blob = list(email.iter_parts())
    test.assertEqual(blob.get_payload(decode=True), encrypted)
    root = ET.fromstring(soap.get_payload(decode=True))
    test.assertEqual(root.findtext(z.SOAP + "Header/" + z.WSA + "To"), z.PT2)
    op = root.find(z.SOAP + "Body/" + z.ZUS + "WyslijPrzesylke")
    test.assertEqual(op[0][0].get("href"), "cid:" + blob["Content-ID"][1:-1])
    test.assertEqual(op[1].text, str(len(encrypted)))
    test.assertEqual(op[2].text, "A & B")
    test.assertEqual(op[5].text, base64.b64encode(hashlib.sha256(encrypted).digest()).decode())
    reply = (f'<s:Envelope xmlns:s="{z.SOAP[1:-1]}"><s:Body><WyslijPrzesylkeResponse xmlns="naws.zus.pl">'
             f'<strB64SkrotPrzesylkiOut>{digest}</strB64SkrotPrzesylkiOut><strIdentyfikator>TEST</strIdentyfikator>'
             '</WyslijPrzesylkeResponse></s:Body></s:Envelope>').encode()
    test.assertEqual(z.tracking_id(reply, digest), "TEST")
    test.assertRaises(ValueError, z.tracking_id, reply, "other")
    test.assertRaises(ValueError, z.tracking_id, reply.replace(b"TEST", b""), digest)
    test.assertRaises(ValueError, z.tracking_id, b"<!DOCTYPE x>" + reply, digest)
    print("PASS detached signature, encryption, MIME, SOAP, response correlation. Offline only.")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as output:
        check(Path(output))
