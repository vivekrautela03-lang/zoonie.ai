from __future__ import annotations

import csv
import io
from pathlib import Path
from PIL import Image
from pypdf import PdfReader
import docx
import openpyxl


def extract_text_from_file(path: Path, ext: str) -> str:
    ext = ext.lower()
    if ext in {".txt", ".md", ".markdown", ".json", ".py", ".ts", ".js"}:
        return path.read_text(encoding="utf-8", errors="replace")

    if ext == ".csv":
        rows: list[str] = []
        with path.open("r", encoding="utf-8", errors="replace", newline="") as f:
            reader = csv.reader(f)
            for idx, row in enumerate(reader):
                if idx > 2000:
                    rows.append("... (truncated after 2000 rows)")
                    break
                rows.append(" | ".join(cell.strip() for cell in row))
        return "\n".join(rows)

    if ext == ".pdf":
        reader = PdfReader(str(path))
        parts: list[str] = []
        for idx, page in enumerate(reader.pages):
            txt = page.extract_text() or ""
            if txt.strip():
                parts.append(f"[Page {idx + 1}]\n{txt.strip()}")
        return "\n\n".join(parts)

    if ext == ".docx":
        document = docx.Document(str(path))
        parts = [p.text.strip() for p in document.paragraphs if p.text.strip()]
        for table in document.tables:
            for row in table.rows:
                row_txt = " | ".join(cell.text.strip() for cell in row.cells)
                if row_txt.strip():
                    parts.append(row_txt)
        return "\n".join(parts)

    if ext == ".xlsx":
        wb = openpyxl.load_workbook(str(path), data_only=True, read_only=True)
        out: list[str] = []
        for sheet_name in wb.sheetnames:
            sheet = wb[sheet_name]
            out.append(f"=== Sheet: {sheet_name} ===")
            for idx, row in enumerate(sheet.iter_rows(values_only=True)):
                if idx > 1500:
                    out.append("... (truncated)")
                    break
                vals = [str(v) if v is not None else "" for v in row]
                if any(vals):
                    out.append(" | ".join(vals))
        wb.close()
        return "\n".join(out)

    if ext in {".png", ".jpg", ".jpeg", ".webp", ".gif"}:
        with Image.open(path) as img:
            return (
                f"[Image Asset: {path.name}]\n"
                f"Format: {img.format}\n"
                f"Dimensions: {img.width}x{img.height}px\n"
                f"Color Mode: {img.mode}"
            )

    return ""
