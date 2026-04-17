from __future__ import annotations

import argparse

from .build import build_site


def main() -> None:
    parser = argparse.ArgumentParser(prog="notus")
    subparsers = parser.add_subparsers(dest="command", required=True)

    subparsers.add_parser("build", help="Scan raw material and regenerate content + site")

    serve_parser = subparsers.add_parser("serve", help="Run the local Notus server")
    serve_parser.add_argument("--host", default="127.0.0.1")
    serve_parser.add_argument("--port", type=int, default=5050)
    serve_parser.add_argument("--debug", action="store_true")

    args = parser.parse_args()
    if args.command == "build":
        build_site()
        return

    from .web import main as serve_main

    serve_main(host=args.host, port=args.port, debug=args.debug)


if __name__ == "__main__":
    main()
