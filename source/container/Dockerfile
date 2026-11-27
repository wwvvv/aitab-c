FROM node:24-bookworm-slim
WORKDIR /app
COPY webos/ddli-lite/package*.json /app/webos/ddli-lite/
RUN cd /app/webos/ddli-lite && npm ci --ignore-scripts --no-audit --no-fund
COPY webos/ddli-lite/tools/pdf-engine/package*.json /app/webos/ddli-lite/tools/pdf-engine/
RUN cd /app/webos/ddli-lite/tools/pdf-engine && npm ci --ignore-scripts --no-audit --no-fund --fetch-retries=1 --fetch-timeout=60000 --loglevel=http
COPY . /app
RUN node --input-type=module -e "import {prepareOcrModels} from './webos/ddli-lite/tools/pdf-engine/ocr-models.mjs'; await prepareOcrModels('/app/webos/ddli-lite/tools/pdf-engine/models')"
USER node
CMD ["node","/app/container/entry.mjs"]
