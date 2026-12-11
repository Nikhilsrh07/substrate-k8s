FROM node:22-alpine

WORKDIR /app
COPY --chown=node:node server.js ./
RUN mkdir -p /workspace && chown node:node /workspace

ENV PORT=80
ENV AGENT_STATE_PATH=/workspace/state.json
USER node

EXPOSE 80
CMD ["node", "server.js"]
