import "server-only"

// Embeddings for handbook chunks and search queries.
//
// Existing planned model, matching the database's vector(1536) columns.
// With no key, ingestion keeps searchable text and reports zero vector embeddings.

export const EMBEDDING_MODEL = "text-embedding-3-small"
export const EMBEDDING_DIMENSIONS = 1536

export class EmbeddingsNotConfiguredError extends Error {
  constructor() {
    super("Embeddings are not configured (OPENAI_API_KEY is missing).")
    this.name = "EmbeddingsNotConfiguredError"
  }
}

/** Whether embeddings can be generated in this environment. */
export function embeddingsAvailable(): boolean {
  return Boolean(process.env.OPENAI_API_KEY?.trim())
}

/** One embedding per input text, in order. */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  const key = process.env.OPENAI_API_KEY?.trim()
  if (!key) throw new EmbeddingsNotConfiguredError()
  if (texts.some(text => !text.trim())) throw new Error("Embedding inputs must contain text.")
  const vectors: number[][] = []
  // Bounded batches avoid provider request limits for long calendars.
  for (let offset = 0; offset < texts.length; offset += 64) {
    const input = texts.slice(offset, offset + 64)
    const response = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: EMBEDDING_MODEL, dimensions: EMBEDDING_DIMENSIONS, encoding_format: "float", input }),
    })
    if (!response.ok) throw new Error(`Embedding service failed (${response.status}).`)
    const result = await response.json() as { data?: { index: number; embedding: number[] }[] }
    if (!Array.isArray(result.data) || result.data.length !== input.length) throw new Error("Embedding service returned incomplete results.")
    const ordered = [...result.data].sort((a, b) => a.index - b.index)
    for (const [index, item] of ordered.entries()) {
      if (item.index !== index || !Array.isArray(item.embedding) || item.embedding.length !== EMBEDDING_DIMENSIONS || item.embedding.some(n => !Number.isFinite(n))) throw new Error("Embedding service returned an invalid vector.")
      vectors.push(item.embedding)
    }
  }
  return vectors
}

/** pgvector text format for inserts and RPC arguments, e.g. "[0.1,0.2,…]". */
export function toVectorLiteral(embedding: number[]) {
  if (embedding.length !== EMBEDDING_DIMENSIONS || embedding.some(n => !Number.isFinite(n))) {
    throw new Error(`Expected ${EMBEDDING_DIMENSIONS} dimensions, got ${embedding.length}.`)
  }
  return `[${embedding.join(",")}]`
}
