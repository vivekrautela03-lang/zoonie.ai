from __future__ import annotations

import ast
import json
import math
import operator
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as SASession

from backend.auth.dependencies import get_current_user
from backend.database.engine import get_db
from backend.database.models import LibraryFile, ModelPreference, User
from backend.models.ollama_client import ollama_client

router = APIRouter(prefix="/api/tools", tags=["tools"])

TOOL_PROMPTS: dict[str, dict[str, str]] = {
    "writing": {
        "name": "Writing Assistant",
        "system": "You are ZOONIE's Writing Assistant. Improve clarity, tone, grammar, and structure while preserving the author's voice. Provide polished output ready to use.",
    },
    "coding": {
        "name": "Coding Assistant",
        "system": "You are ZOONIE's Coding Assistant. Write clean, production-grade code with brief architectural reasoning, edge-case handling, and clear syntax-highlighted blocks.",
    },
    "summarizer": {
        "name": "Document Summariser",
        "system": "You are ZOONIE's Document Summariser. Produce an executive summary, key takeaways in bullet points, and important action items grounded strictly in the provided text.",
    },
    "translator": {
        "name": "Translator",
        "system": "You are ZOONIE's Local Translator. Translate the text accurately, preserving nuance, formatting, and technical terms.",
    },
    "data_analyst": {
        "name": "Data Analyst",
        "system": "You are ZOONIE's Data Analyst. Analyse the provided dataset or metrics, identify trends, anomalies, summary statistics, and present clear Markdown tables.",
    },
    "research": {
        "name": "Research Assistant",
        "system": "You are ZOONIE's Research Assistant. Break down complex questions systematically with structured hypotheses, comparisons, and clear limitations.",
    },
    "file_analyser": {
        "name": "File Analyser",
        "system": "You are ZOONIE's File Analyser. Inspect the extracted document content, outline its structure, entities, risks, and key insights. Clearly separate document facts from general notes.",
    },
    "study": {
        "name": "Study Assistant",
        "system": "You are ZOONIE's Study Assistant. Explain concepts clearly with step-by-step intuition, examples, and 3 quick self-test flashcards at the end.",
    },
}

# Safe math AST evaluator (no eval/exec!)
_BIN_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}
_UNARY_OPS = {ast.UAdd: operator.pos, ast.USub: operator.neg}
_MATH_FUNCS = {
    "sqrt": math.sqrt,
    "sin": math.sin,
    "cos": math.cos,
    "tan": math.tan,
    "log": math.log,
    "log10": math.log10,
    "exp": math.exp,
    "abs": abs,
    "round": round,
    "floor": math.floor,
    "ceil": math.ceil,
    "pow": pow,
}
_MATH_CONSTS = {"pi": math.pi, "e": math.e, "tau": math.tau}


def _safe_eval_node(node: ast.AST) -> float:
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return float(node.value)
    if isinstance(node, ast.Name) and node.id in _MATH_CONSTS:
        return float(_MATH_CONSTS[node.id])
    if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY_OPS:
        return _UNARY_OPS[type(node.op)](_safe_eval_node(node.operand))
    if isinstance(node, ast.BinOp) and type(node.op) in _BIN_OPS:
        left = _safe_eval_node(node.left)
        right = _safe_eval_node(node.right)
        if isinstance(node.op, ast.Pow) and abs(right) > 1000:
            raise ValueError("Exponent too large.")
        return float(_BIN_OPS[type(node.op)](left, right))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _MATH_FUNCS:
        args = [_safe_eval_node(a) for a in node.args]
        return float(_MATH_FUNCS[node.func.id](*args))
    raise ValueError("Unsupported mathematical expression.")


class CalcRequest(BaseModel):
    expression: str = Field(..., min_length=1, max_length=256)


class ToolRunRequest(BaseModel):
    tool_id: str
    input_text: str = Field(default="", max_length=32000)
    extra_instruction: str = Field(default="", max_length=2000)
    file_id: str | None = None
    model: str | None = None


@router.post("/calculate")
def calculate(payload: CalcRequest, user: User = Depends(get_current_user)):
    expr = payload.expression.strip().replace("^", "**")
    try:
        tree = ast.parse(expr, mode="eval")
        val = _safe_eval_node(tree.body)
        formatted = str(int(val)) if val.is_integer() else f"{val:.10g}"
        return {"expression": payload.expression, "result": formatted, "numeric": val}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid math expression: {exc}")


@router.get("/extract/{file_id}")
def extract_tool(
    file_id: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    rec = db.query(LibraryFile).filter_by(id=file_id, user_id=user.id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Library file not found.")
    text = rec.extracted_text or ""
    words = len(text.split())
    lines = len(text.splitlines())
    return {
        "file_id": rec.id,
        "filename": rec.filename,
        "file_ext": rec.file_ext,
        "size_bytes": rec.size_bytes,
        "word_count": words,
        "line_count": lines,
        "char_count": len(text),
        "extracted_text": text,
    }


@router.post("/run")
async def run_ai_tool(
    payload: ToolRunRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    spec = TOOL_PROMPTS.get(payload.tool_id)
    if not spec:
        raise HTTPException(status_code=400, detail=f"Unknown tool '{payload.tool_id}'.")

    runtime = await ollama_client.check_status()
    if not runtime["running"]:
        raise HTTPException(
            status_code=503,
            detail="Local Ollama runtime is not running. Start Ollama to run AI tools offline.",
        )

    installed = await ollama_client.list_installed_models()
    chat_models = [m["name"] for m in installed if not m["is_embedding_model"]]
    if not chat_models:
        raise HTTPException(
            status_code=503,
            detail="No local chat model installed. Download a model in Model Manager first.",
        )

    pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
    model_name = payload.model or (pref.default_model if pref else "")
    if model_name not in chat_models:
        model_name = chat_models[0]

    file_context = ""
    if payload.file_id:
        rec = db.query(LibraryFile).filter_by(id=payload.file_id, user_id=user.id).first()
        if not rec:
            raise HTTPException(status_code=404, detail="Attached file not found.")
        file_context = f"\n\n--- Attached Local File: {rec.filename} ---\n{(rec.extracted_text or '')[:14000]}"

    user_content = payload.input_text.strip()
    if payload.extra_instruction.strip():
        user_content = f"Instructions: {payload.extra_instruction.strip()}\n\n{user_content}"
    if file_context:
        user_content += file_context

    if not user_content.strip():
        raise HTTPException(status_code=400, detail="Provide input text or select a file from Library.")

    messages = [
        {"role": "system", "content": spec["system"]},
        {"role": "user", "content": user_content},
    ]

    async def stream():
        try:
            async for chunk in ollama_client.chat_stream(model_name, messages):
                yield f"data: {json.dumps(chunk)}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'error': str(exc), 'done': True})}\n\n"

    return StreamingResponse(stream(), media_type="text/event-stream")
