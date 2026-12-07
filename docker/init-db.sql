-- Enable pgvector extension and create dedicated schema for LangGraph checkpointer
CREATE EXTENSION IF NOT EXISTS vector;
CREATE SCHEMA IF NOT EXISTS langgraph;
