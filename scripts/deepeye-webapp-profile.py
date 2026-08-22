#!/usr/bin/env python3
"""Generate a Deep Eye profile tailored to this Node/Three.js web application.

Run this from the Deep Eye virtualenv because it uses PyYAML, which is already
part of Deep Eye's dependencies.
"""

from __future__ import annotations

import argparse
from pathlib import Path
import yaml

COMMON_DISABLED = {
    # Stack-incompatible checks for this project (Node.js + Three.js + Vite).
    "log4shell",
    "frida_mobile",
    "android_static",
    "ios_plist",
    "mobile_ssl_pinning",
    "mobile_ai_chain",
    "php_webshell",
    # Host/network posture is audited separately from the web application.
    "port_scanner",
    # The application itself exposes no WebSocket endpoint. Vite HMR is dev-only.
    "websocket",
    "websocket_deep",
}

LOCAL_ONLY_DISABLED = {
    # Request-smuggling conclusions are not meaningful against the dev server.
    # Keep these checks for the real production proxy/CDN profile.
    "http_smuggling",
    "h2_smuggle",
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-config", required=True, help="Deep Eye config/config.yaml")
    parser.add_argument("--output", required=True, help="Path for generated YAML")
    parser.add_argument("--mode", choices=["local", "production"], default="local")
    parser.add_argument("--target", required=True, help="Authorized scan target URL")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    base_path = Path(args.base_config)
    data = yaml.safe_load(base_path.read_text(encoding="utf-8")) or {}

    scanner = data.setdefault("scanner", {})
    scanner["target_url"] = args.target
    scanner["full_scan"] = False
    scanner["quick_scan"] = False

    vuln = data.setdefault("vulnerability_scanner", {})
    enabled = list(vuln.get("enabled_checks", []))
    disabled = set(COMMON_DISABLED)
    if args.mode == "local":
        disabled |= LOCAL_ONLY_DISABLED
    vuln["enabled_checks"] = [name for name in enabled if name not in disabled]

    websocket = data.setdefault("websocket", {})
    websocket["enabled"] = False

    recon = data.setdefault("reconnaissance", {})
    modules = list(recon.get("enabled_modules", []))
    recon["enabled_modules"] = [name for name in modules if name != "port_scanning"]

    reporting = data.setdefault("reporting", {})
    reporting["dedupe"] = True

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(yaml.safe_dump(data, sort_keys=False, allow_unicode=True), encoding="utf-8")

    removed = sorted(set(enabled) - set(vuln["enabled_checks"]))
    print(f"Deep Eye profile written to {output}")
    print(f"Mode: {args.mode}")
    print(f"Target: {args.target}")
    print("Disabled checks:")
    for name in removed:
        print(f"  - {name}")
    if args.mode == "production":
        print("Request-smuggling checks remain enabled for the real proxy/CDN path.")


if __name__ == "__main__":
    main()
