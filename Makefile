.PHONY: help install dev build start lint clean docker-build docker-up docker-down docker-logs compose-litellm

IMAGE_NAME ?= relay-studio:latest

help:
	@echo "Relay Studio — Available targets:"
	@echo "  make install          Install npm dependencies"
	@echo "  make dev              Run local dev server (Express + Vite on :3000)"
	@echo "  make build            Build frontend production bundle"
	@echo "  make start            Start production server on :3000"
	@echo "  make lint             Run TypeScript typecheck"
	@echo "  make clean            Remove build artifacts"
	@echo "  make docker-build     Build Docker image"
	@echo "  make docker-up        Start containers in background"
	@echo "  make docker-down      Stop containers"
	@echo "  make docker-logs      Tail container logs"
	@echo "  make compose-litellm  Start Relay Studio + local LiteLLM proxy"

install:
	npm install

dev:
	npm run dev

build:
	npm run build

start:
	NODE_ENV=production npm start

lint:
	npm run lint

clean:
	npm run clean

docker-build:
	docker build -t $(IMAGE_NAME) .

docker-up:
	docker compose up -d --build

docker-down:
	docker compose down

docker-logs:
	docker compose logs -f

compose-litellm:
	docker compose --profile litellm up -d --build
