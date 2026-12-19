FROM python:3.13-slim
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY service.py .
USER 65534
ENV MEDIA_BIND=0.0.0.0
CMD ["python","service.py"]
