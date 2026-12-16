"""Package the extension with a deployment-specific default. No secrets are bundled."""
import argparse
import json
import os
import shutil
from pathlib import Path
from urllib.parse import urlsplit

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("environment", choices=["development", "production"])
environment = parser.parse_args().environment
output = root / "dist" / environment
local = "http://127.0.0.1:8765"
base = os.environ.get("FORMGUARD_BACKEND_URL", local if environment == "development" else "").strip().rstrip("/")
url = urlsplit(base)
if base and (url.scheme != "https" and not (environment == "development" and base == local)
             or not url.hostname or url.username or url.password or url.query or url.fragment):
    parser.error("Provide an HTTPS service base URL without credentials, query or fragment.")
shutil.copytree(root / "extension", output, dirs_exist_ok=True)
settings = output / "lib" / "settings.js"
settings.write_text(settings.read_text(encoding="utf8").replace("backendUrl: '" + local + "'", "backendUrl: " + json.dumps(base)), encoding="utf8")
manifest = output / "manifest.json"
data = json.loads(manifest.read_text(encoding="utf8"))
if environment == "production":
    data["host_permissions"] = []
if base:
    origin = f"{url.scheme}://{url.netloc}/*"
    if origin not in data["host_permissions"]:
        data["host_permissions"].append(origin)
manifest.write_text(json.dumps(data, indent=2), encoding="utf8")
print(output)
