-- pgvector: the vector type and similarity operators
CREATE EXTENSION IF NOT EXISTS vector;

-- AlterTable
ALTER TABLE "articles" ADD COLUMN     "index_error" TEXT,
ADD COLUMN     "indexed_version" INTEGER;

-- CreateTable
CREATE TABLE "article_chunks" (
    "id" UUID NOT NULL,
    "article_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "heading" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "embedding" vector(1536),
    "embedding_model" TEXT,
    "search_vector" tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('english', "heading"), 'A') ||
        setweight(to_tsvector('english', "content"), 'B')
    ) STORED,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "article_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "article_chunks_organization_id_idx" ON "article_chunks"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "article_chunks_article_id_position_key" ON "article_chunks"("article_id", "position");

-- AddForeignKey
ALTER TABLE "article_chunks" ADD CONSTRAINT "article_chunks_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Search by meaning: approximate nearest neighbours by cosine distance (<=>)
CREATE INDEX "article_chunks_embedding_idx" ON "article_chunks"
    USING hnsw ("embedding" vector_cosine_ops);

-- Keyword search
CREATE INDEX "article_chunks_search_vector_idx" ON "article_chunks"
    USING gin ("search_vector");
