"""Offline EWD 2.27 §5.2.1 / appendix 2. No login, network transport or production endpoint."""
import base64
import hashlib
import io
import re
import subprocess
import tempfile
import uuid
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

PT2 = "https://www.pt2.zus.pl/SDWI_AWS2/NawsUslugi.svc"
# DER fingerprint from ZUS BIP, test encryption certificate 05d8ab379408f37c13509eac2c1f1591.
CERT_SHA256 = "87a4f8adf233096e352a406ad1223529a3b87c9d7b9e9b3a555ed9925a5c514e"
# Only the byte-for-byte output of scripts/tax-fixtures.cjs, kedu-full-skala.xml.
DRA_SHA256 = "492bfb1cef583ac80f274043d88cd62b1746a3d751bcfea257eabcd562c68f8e"
SOAP = "{http://www.w3.org/2003/05/soap-envelope}"
WSA = "{http://www.w3.org/2005/08/addressing}"
XOP = "{http://www.w3.org/2004/08/xop/include}"
ZUS = "{naws.zus.pl}"
MIME = b"application/vnd.etsi.asic-s+zip"


def openssl(*args, data=b""):
    return subprocess.run(["openssl", *args], input=data, capture_output=True, check=True).stdout


def test_envelope(container, anchor, cert_der):
    """Check a detached signature against a test trust root, then encrypt. No private key required."""
    if hashlib.sha256(cert_der).hexdigest() != CERT_SHA256:
        raise ValueError("Nieznany certyfikat PT2")
    if len(container) > 1024 * 1024:
        raise ValueError("Za duży kontener")
    with zipfile.ZipFile(io.BytesIO(container)) as archive:
        files = archive.infolist()
        if (len(files) != 3 or files[0].filename != "mimetype"
                or files[0].compress_type != zipfile.ZIP_STORED
                or set(archive.namelist()) != {"mimetype", "DRA.xml", "META-INF/signature.p7s"}
                or any(f.file_size > 512 * 1024 or f.flag_bits & 1 for f in files)
                or archive.read("mimetype") != MIME):
            raise ValueError("Nieobsługiwany kontener ASiC-S")
        xml = archive.read("DRA.xml")
        if hashlib.sha256(xml).hexdigest() != DRA_SHA256:
            raise ValueError("Dozwolony tylko testowy DRA")
        signature = archive.read("META-INF/signature.p7s")
    with tempfile.TemporaryDirectory() as tmp:
        doc = Path(tmp) / "DRA.xml"
        doc.write_bytes(xml)
        verified = openssl("cms", "-verify", "-binary", "-cades", "-inform", "DER", "-content", doc,
                           "-CAfile", anchor, "-no-CApath", "-no-CAstore", "-purpose", "any", data=signature)
        if verified != xml:
            raise ValueError("Inne dane w podpisie")
        public = Path(tmp) / "pt2.pem"
        public.write_bytes(openssl("x509", "-inform", "DER", "-outform", "PEM", data=cert_der))
        openssl("x509", "-in", public, "-checkend", "0", "-noout")
        return openssl("cms", "-encrypt", "-binary", "-aes-256-cbc", "-outform", "DER", public, data=container)


def mtom(encrypted, producer):
    if not encrypted or not re.fullmatch(r"[^\x00-\x1f]{1,64}", producer) or not producer.strip():
        raise ValueError("Brak przesyłki lub niepoprawne dane producenta")
    token = uuid.uuid4().hex
    boundary = "fp-" + token
    digest = base64.b64encode(hashlib.sha256(encrypted).digest()).decode("ascii")
    root = ET.Element(SOAP + "Envelope")
    header = ET.SubElement(root, SOAP + "Header")
    for field, value in (("Action", "naws.zus.pl/WyslijPrzesylke"), ("To", PT2)):
        ET.SubElement(header, WSA + field, {SOAP + "mustUnderstand": "1"}).text = value
    ET.SubElement(header, WSA + "MessageID").text = "urn:uuid:" + str(uuid.uuid4())
    ET.SubElement(ET.SubElement(header, WSA + "ReplyTo"), WSA + "Address").text = WSA[1:-1] + "/anonymous"
    body = ET.SubElement(ET.SubElement(root, SOAP + "Body"), ZUS + "WyslijPrzesylke")
    ET.SubElement(ET.SubElement(body, ZUS + "pbyPrzesylka"), XOP + "Include", href=f"cid:{token}@fp")
    for tag, value in (
        ("uiPrzesylkaDlugosc", str(len(encrypted))), ("strNazwaProducenta", producer),
        ("strNazwaOprogramowania", "FakturaProsto"), ("strWersjaOprogramowania", "0.1.0"),
        ("strB64SkrotPrzesylkiIn", digest), ("strTypPrzesylki", "SDWI3.CMS.ASIC.CADESB.KEDUXML"),
        ("metodaPodpisu", "0"), ("strB64SkrotPrzesylkiOut", ""), ("strIdentyfikator", ""),
    ):
        ET.SubElement(body, ZUS + tag).text = value
    content_type = (f'multipart/related; type="application/xop+xml"; start="<root@fp>"; '
                    f'start-info="application/soap+xml"; boundary="{boundary}"')
    marker = b"--" + boundary.encode()
    message = b"\r\n".join([
        marker, b'Content-Type: application/xop+xml; charset=UTF-8; type="application/soap+xml"',
        b'Content-Transfer-Encoding: 8bit', b'Content-ID: <root@fp>', b'', ET.tostring(root, encoding="utf-8"),
        marker, b'Content-Type: application/octet-stream', b'Content-Transfer-Encoding: binary',
        f'Content-ID: <{token}@fp>'.encode(), b'', encrypted, marker + b"--", b'',
    ])
    return content_type, message, digest


def tracking_id(xml, digest):
    """Extract a matching transport ID only. This is never proof of acceptance."""
    if len(xml) > 65536 or "<!" in xml.decode("utf-8") or b"\0" in xml:
        raise ValueError("Nieprawidłowa odpowiedź")
    root = ET.fromstring(xml.decode("utf-8"))
    body = root.find(SOAP + "Body")
    if (root.tag != SOAP + "Envelope" or len(root.findall(SOAP + "Body")) != 1
            or len(body) != 1 or body[0].tag != ZUS + "WyslijPrzesylkeResponse"):
        raise ValueError("Brak odpowiedzi WyslijPrzesylke")
    response = body[0]
    if ([e.tag for e in response] != [ZUS + "strB64SkrotPrzesylkiOut", ZUS + "strIdentyfikator"]
            or not digest or response[0].text != digest or not (response[1].text or "").strip()):
        raise ValueError("Niepotwierdzony skrót lub brak identyfikatora")
    return response[1].text.strip()
