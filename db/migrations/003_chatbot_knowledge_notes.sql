-- Add free-form establishment FAQ / knowledge notes for chatbot RAG indexing.
ALTER TABLE chatbot_settings
  ADD COLUMN IF NOT EXISTS knowledge_notes text NOT NULL DEFAULT '';
