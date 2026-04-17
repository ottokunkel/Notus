from __future__ import annotations

import json
import re
import shutil
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import yaml
from jinja2 import Environment, FileSystemLoader, select_autoescape
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "raw"
CONTENT_DIR = ROOT / "content"
SITE_DIR = ROOT / "site"
TEMPLATE_DIR = ROOT / "templates"

SOURCE_SUFFIXES = {".pdf", ".md", ".markdown", ".txt"}
SIDE_CAR_SUFFIXES = (".yaml", ".yml", ".json")
DIR_META_NAMES = ("meta.yaml", "meta.yml", "meta.json")


@dataclass
class SourceRecord:
    relative_path: str
    source_type: str
    raw_path: str
    site_path: str


@dataclass
class UnitRecord:
    id: str
    title: str
    order: int | None
    summary: str
    topics: list[str]
    source_type: str
    status: str
    warnings: list[str]
    show_in_index: bool
    source_files: list[SourceRecord]
    source_text_path: str
    raw_links: list[str]
    unit_url: str
    lesson_url: str | None
    practice_url: str | None
    has_lesson: bool
    has_practice: bool


def load_config() -> dict[str, Any]:
    config_path = ROOT / "config.yaml"
    if not config_path.exists():
        return {}
    with config_path.open() as handle:
        return yaml.safe_load(handle) or {}


def build_site() -> list[UnitRecord]:
    CONTENT_DIR.mkdir(parents=True, exist_ok=True)
    SITE_DIR.mkdir(parents=True, exist_ok=True)
    (SITE_DIR / "units").mkdir(parents=True, exist_ok=True)
    RAW_DIR.mkdir(parents=True, exist_ok=True)

    config = load_config()
    env = Environment(
        loader=FileSystemLoader(TEMPLATE_DIR),
        autoescape=select_autoescape(("html", "xml")),
        trim_blocks=True,
        lstrip_blocks=True,
    )

    clear_generated_raw()
    units = collect_units()
    render_site(units, env, config)
    write_manifest(units, config)
    prune_stale_content(units)
    prune_stale_unit_indexes(units)
    return units


def clear_generated_raw() -> None:
    raw_site_dir = SITE_DIR / "raw"
    if raw_site_dir.exists():
        shutil.rmtree(raw_site_dir)
    raw_site_dir.mkdir(parents=True, exist_ok=True)


def collect_units() -> list[UnitRecord]:
    units: list[UnitRecord] = []
    for entry in sorted(RAW_DIR.iterdir(), key=lambda path: path.name.lower()):
        if entry.name.startswith("."):
            continue
        if entry.is_file() and entry.suffix.lower() in SIDE_CAR_SUFFIXES:
            continue
        unit = build_unit(entry)
        if unit is not None:
            units.append(unit)
    units.sort(key=lambda unit: (unit.order is None, unit.order if unit.order is not None else unit.title.lower(), unit.title.lower()))
    return units


def build_unit(entry: Path) -> UnitRecord | None:
    metadata = load_metadata(entry)
    source_paths = list_source_paths(entry)
    if not source_paths:
        return None

    slug = slugify(str(metadata.get("id") or strip_order_prefix(entry.stem if entry.is_file() else entry.name)))
    title = str(metadata.get("title") or infer_title(entry))
    order = infer_order(metadata.get("order"), entry.name)
    topics = normalize_topics(metadata.get("topics"))
    warnings: list[str] = []
    text_chunks: list[str] = []
    source_records: list[SourceRecord] = []
    raw_links: list[str] = []
    detected_types: set[str] = set()

    raw_output_dir = SITE_DIR / "raw" / slug
    raw_output_dir.mkdir(parents=True, exist_ok=True)

    for source_path in source_paths:
        relative_source = source_path.relative_to(entry if entry.is_dir() else entry.parent)
        source_type = classify_source_type(source_path)
        detected_types.add(source_type)
        extracted = extract_text(source_path, warnings)
        if extracted.strip():
            text_chunks.append(f"## {relative_source.as_posix()}\n\n{extracted.strip()}\n")
        else:
            warnings.append(f"No extractable text found in {source_path.name}.")

        raw_target = raw_output_dir / relative_source
        raw_target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source_path, raw_target)

        site_path = f"raw/{slug}/{relative_source.as_posix()}"
        raw_links.append(site_path)
        source_records.append(
            SourceRecord(
                relative_path=relative_source.as_posix(),
                source_type=source_type,
                raw_path=str(source_path.relative_to(ROOT)),
                site_path=site_path,
            )
        )

    combined_text = "\n".join(text_chunks).strip()
    summary = str(metadata.get("summary") or metadata.get("description") or extract_summary(combined_text or title))
    source_type = (
        str(metadata.get("source_type"))
        if metadata.get("source_type")
        else "mixed" if len(detected_types) > 1 else next(iter(detected_types))
    )
    status = "ready" if combined_text else "degraded"
    show_in_index = bool(metadata.get("show_in_index", True))

    unit_dir = CONTENT_DIR / slug
    unit_dir.mkdir(parents=True, exist_ok=True)
    source_text_path = unit_dir / "source.md"
    write_text(source_text_path, combined_text + ("\n" if combined_text else ""))

    lesson_path = SITE_DIR / "units" / slug / "lesson.html"
    practice_path = SITE_DIR / "units" / slug / "practice.html"

    unit = UnitRecord(
        id=slug,
        title=title,
        order=order,
        summary=summary,
        topics=topics,
        source_type=source_type,
        status=status,
        warnings=dedupe(warnings),
        show_in_index=show_in_index,
        source_files=source_records,
        source_text_path=str(source_text_path.relative_to(ROOT)),
        raw_links=raw_links,
        unit_url=f"units/{slug}/",
        lesson_url=f"units/{slug}/lesson.html" if lesson_path.exists() else None,
        practice_url=f"units/{slug}/practice.html" if practice_path.exists() else None,
        has_lesson=lesson_path.exists(),
        has_practice=practice_path.exists(),
    )
    write_json(unit_dir / "meta.json", asdict(unit))
    return unit


def prune_stale_unit_indexes(units: list[UnitRecord]) -> None:
    active = {unit.id for unit in units}
    units_dir = SITE_DIR / "units"
    if not units_dir.exists():
        return
    for path in units_dir.iterdir():
        if not path.is_dir():
            continue
        index_path = path / "index.html"
        if path.name not in active and index_path.exists():
            index_path.unlink()
        if path.name not in active and not any(path.iterdir()):
            path.rmdir()


def prune_stale_content(units: list[UnitRecord]) -> None:
    active = {unit.id for unit in units}
    for path in CONTENT_DIR.iterdir():
        if not path.is_dir():
            continue
        if path.name not in active:
            shutil.rmtree(path)


def render_site(units: list[UnitRecord], env: Environment, config: dict[str, Any]) -> None:
    index_template = env.get_template("index.html.j2")
    unit_template = env.get_template("unit.html.j2")

    visible_units = [unit for unit in units if unit.show_in_index]
    write_text(
        SITE_DIR / "index.html",
        index_template.render(
            config=config,
            units=visible_units,
            root_prefix=".",
            tutor_title=config.get("tutor_title", "Study Assistant"),
            generated_by="notus.build",
        ),
    )

    for unit in units:
        unit_dir = SITE_DIR / "units" / unit.id
        unit_dir.mkdir(parents=True, exist_ok=True)
        source_text = (ROOT / unit.source_text_path).read_text(encoding="utf-8") if unit.source_text_path else ""
        display_text, is_truncated = truncate_source(source_text)
        write_text(
            unit_dir / "index.html",
            unit_template.render(
                config=config,
                unit=unit,
                source_text=display_text,
                source_truncated=is_truncated,
                root_prefix="../..",
                tutor_title=config.get("tutor_title", "Study Assistant"),
            ),
        )


def write_manifest(units: list[UnitRecord], config: dict[str, Any]) -> None:
    payload = {
        "site": {
            "title": config.get("site_title", "Notus"),
            "subtitle": config.get("site_subtitle", ""),
            "description": config.get("site_description", ""),
        },
        "units": [asdict(unit) for unit in units],
    }
    write_json(CONTENT_DIR / "index.json", payload)


def list_source_paths(entry: Path) -> list[Path]:
    if entry.is_file():
        return [entry] if entry.suffix.lower() in SOURCE_SUFFIXES else []

    paths: list[Path] = []
    for path in sorted(entry.rglob("*")):
        if path.is_dir():
            continue
        if path.name.startswith("."):
            continue
        if path.name in DIR_META_NAMES:
            continue
        if path.suffix.lower() in SOURCE_SUFFIXES:
            paths.append(path)
    return paths


def load_metadata(entry: Path) -> dict[str, Any]:
    if entry.is_dir():
        for name in DIR_META_NAMES:
            candidate = entry / name
            if candidate.exists():
                return parse_metadata_file(candidate)
        return {}

    for suffix in SIDE_CAR_SUFFIXES:
        candidate = entry.with_suffix(suffix)
        if candidate.exists():
            return parse_metadata_file(candidate)
    return {}


def parse_metadata_file(path: Path) -> dict[str, Any]:
    raw = path.read_text(encoding="utf-8")
    if path.suffix.lower() == ".json":
        return json.loads(raw)
    return yaml.safe_load(raw) or {}


def extract_text(path: Path, warnings: list[str]) -> str:
    if path.suffix.lower() == ".pdf":
        return extract_pdf_text(path, warnings)
    return path.read_text(encoding="utf-8", errors="ignore")


def extract_pdf_text(path: Path, warnings: list[str]) -> str:
    try:
        reader = PdfReader(str(path))
    except Exception as exc:  # pragma: no cover - error path depends on local files
        warnings.append(f"Failed to open PDF {path.name}: {exc}")
        return ""

    page_text: list[str] = []
    for index, page in enumerate(reader.pages, start=1):
        try:
            text = page.extract_text() or ""
        except Exception as exc:  # pragma: no cover - error path depends on local files
            warnings.append(f"Failed to extract page {index} from {path.name}: {exc}")
            text = ""
        if text.strip():
            page_text.append(text.strip())
    return "\n\n".join(page_text)


def extract_summary(text: str, limit: int = 220) -> str:
    cleaned = []
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        cleaned.append(stripped)
        if len(" ".join(cleaned)) >= limit:
            break
    joined = re.sub(r"\s+", " ", " ".join(cleaned)).strip()
    if not joined:
        return "Source material available for this unit."
    if len(joined) <= limit:
        return joined
    return joined[: limit - 1].rstrip() + "…"


def infer_title(entry: Path) -> str:
    base = entry.stem if entry.is_file() else entry.name
    base = strip_order_prefix(base)
    words = re.sub(r"[_\-]+", " ", base).strip()
    return words.title() if words else "Untitled Unit"


def infer_order(value: Any, name: str) -> int | None:
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.isdigit():
        return int(value)
    match = re.match(r"^(\d+)", name)
    return int(match.group(1)) if match else None


def normalize_topics(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        return [part.strip() for part in value.split(",") if part.strip()]
    if isinstance(value, list):
        return [str(part).strip() for part in value if str(part).strip()]
    return []


def classify_source_type(path: Path) -> str:
    if path.suffix.lower() == ".pdf":
        return "pdf"
    if path.suffix.lower() in {".md", ".markdown"}:
        return "markdown"
    return "text"


def strip_order_prefix(name: str) -> str:
    return re.sub(r"^\d+[\s._-]*", "", name).strip()


def slugify(value: str) -> str:
    value = value.lower()
    value = re.sub(r"[^a-z0-9]+", "-", value)
    value = value.strip("-")
    return value or "unit"


def truncate_source(text: str, limit: int = 16000) -> tuple[str, bool]:
    if len(text) <= limit:
        return text, False
    return text[:limit].rstrip() + "\n\n...[truncated]", True


def dedupe(items: list[str]) -> list[str]:
    seen: set[str] = set()
    output: list[str] = []
    for item in items:
        if item in seen:
            continue
        seen.add(item)
        output.append(item)
    return output


def write_json(path: Path, data: Any) -> None:
    write_text(path, json.dumps(data, indent=2, sort_keys=False) + "\n")


def write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
