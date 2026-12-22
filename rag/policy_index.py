"""LlamaIndex + LanceDB policy RAG layer with keyword fallback for Demo/Safe Mode."""

from __future__ import annotations

import os
from pathlib import Path
from typing import List

BASE_DIR = Path(__file__).resolve().parent.parent
POLICIES_DIR = BASE_DIR / "data" / "policies"
LANCEDB_DIR = BASE_DIR / "lancedb_store"

_cached_index = None


def _keyword_fallback(query: str, top_k: int = 3) -> str:
    """Zero-dependency retrieval fallback when DEMO_MODE=true or no API key is set."""
    q_tokens = {tok.lower().strip(".,?!()") for tok in query.split() if len(tok) > 2}
    scored_chunks: List[tuple[int, str]] = []
    for md_file in sorted(POLICIES_DIR.glob("*.md")):
        sections = md_file.read_text(encoding="utf-8").split("\n## ")
        for i, raw in enumerate(sections):
            chunk = raw if i == 0 else "## " + raw
            c_lower = chunk.lower()
            score = sum(1 for tok in q_tokens if tok in c_lower)
            if score > 0:
                scored_chunks.append((score, f"[{md_file.name}]\n{chunk.strip()}"))
    scored_chunks.sort(key=lambda x: x[0], reverse=True)
    if not scored_chunks:
        # Return return policy summary if query had no direct hits
        return (POLICIES_DIR / "return_refund_policy.md").read_text(encoding="utf-8")[:1200]
    return "\n\n---\n\n".join(text for _, text in scored_chunks[:top_k])


def build_or_load_index(force_rebuild: bool = False):
    """Build or load the LlamaIndex VectorStoreIndex backed by LanceDB."""
    global _cached_index
    if _cached_index is not None and not force_rebuild:
        return _cached_index

    from llama_index.core import Settings, SimpleDirectoryReader, StorageContext, VectorStoreIndex
    from llama_index.embeddings.google_genai import GoogleGenAIEmbedding
    from llama_index.llms.google_genai import GoogleGenAI
    from llama_index.vector_stores.lancedb import LanceDBVectorStore

    api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is required to build LanceDB embeddings.")

    Settings.llm = GoogleGenAI(
        model=os.getenv("MODEL_NAME", "gemini-3.8-flash"),
        api_key=api_key,
    )
    Settings.embed_model = GoogleGenAIEmbedding(
        model_name=os.getenv("EMBEDDING_MODEL", "gemini-embedding-2-preview"),
        api_key=api_key,
    )

    vector_store = LanceDBVectorStore(
        uri=str(LANCEDB_DIR),
        table_name="store_policies",
        mode="overwrite" if force_rebuild else "append",
        query_type="vector",
    )
    storage_context = StorageContext.from_defaults(vector_store=vector_store)
    documents = SimpleDirectoryReader(str(POLICIES_DIR)).load_data()
    _cached_index = VectorStoreIndex.from_documents(documents, storage_context=storage_context)
    return _cached_index


def query_policies(question: str, top_k: int = 3) -> str:
    """Retrieve relevant policy passages via LanceDB RAG, with Safe Mode fallback."""
    demo_mode = os.getenv("DEMO_MODE", "true").lower() == "true"
    has_key = bool(os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY"))
    if demo_mode or not has_key:
        return _keyword_fallback(question, top_k=top_k)

    try:
        index = build_or_load_index(force_rebuild=not LANCEDB_DIR.exists())
        retriever = index.as_retriever(similarity_top_k=top_k)
        nodes = retriever.retrieve(question)
        return "\n\n---\n\n".join(n.get_content() for n in nodes)
    except Exception:
        return _keyword_fallback(question, top_k=top_k)


if __name__ == "__main__":
    from dotenv import load_dotenv

    load_dotenv()
    idx = build_or_load_index(force_rebuild=True)
    print("Indexed policies into LanceDB at:", LANCEDB_DIR)
