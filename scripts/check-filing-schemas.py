"""Validate freshly generated, fictitious filings. Never transmit XML to a validator."""
import argparse
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import tempfile
from lxml import etree

HERE = Path(__file__).resolve().parent
SOURCES = json.loads((HERE / "schemas" / "filings.json").read_text())
args = argparse.ArgumentParser()
args.add_argument("--cache", type=Path, required=True, help="Local directory for public XSDs")
args.add_argument("--offline", action="store_true")
opts = args.parse_args()
cache = opts.cache.resolve()
cache.mkdir(parents=True, exist_ok=True)


def fetch(name):
    item = SOURCES[name]
    path = cache / name
    data = path.read_bytes() if path.exists() or opts.offline else subprocess.check_output(
        ["curl", "-fsSL", "--proto", "=https", "--retry", "2", "--max-time", "40", item["url"]]
    )
    if hashlib.sha256(data).hexdigest() != item["sha256"]:
        raise ValueError(f"{name} changed. Review the official schema before updating the checksum.")
    if not path.exists():
        path.write_bytes(data)


class Local(etree.Resolver):
    def resolve(self, url, public_id, context):
        name = url.split("/")[-1]
        if name not in SOURCES:
            raise ValueError(f"Unknown schema {name}")
        return self.resolve_filename(str(cache / name), context)


with ThreadPoolExecutor(max_workers=4) as pool:
    list(pool.map(fetch, SOURCES))
parser = etree.XMLParser(resolve_entities=False, no_network=True)
parser.resolvers.add(Local())
schemas = {n: etree.XMLSchema(etree.parse(str(cache / (n + ".xsd")), parser))
           for n in ("new28", "new36", "new36l", "kedu")}
for cycle in ("M", "K"):
    xsd = HERE / "schemas" / "jpk" / ("jpk-v7" + cycle.lower() + "3.xsd")
    schemas["jpk-" + cycle] = etree.XMLSchema(etree.parse(str(xsd), etree.XMLParser(no_network=True, resolve_entities=False)))
with tempfile.TemporaryDirectory() as output:
    subprocess.run(["node", str(HERE / "tax-fixtures.cjs"), output], check=True)
    tested = set()
    for doc in sorted(Path(output).glob("*.xml")):
        name = doc.stem[:5] if doc.stem.startswith("jpk-") else doc.stem.split("-")[0]
        schemas[name].assertValid(etree.fromstring(doc.read_bytes(), parser))
        print("PASS", doc.stem)
        tested.add(name)
    assert tested == set(schemas)
