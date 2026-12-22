FROM python:3.12-slim
WORKDIR /app
COPY seed_data.json server.py ./
COPY public ./public
ENV PORT=8080
EXPOSE 8080
CMD ["python3", "server.py"]
