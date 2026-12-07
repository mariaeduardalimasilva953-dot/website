import app from "../src/server.js";
import { restoreVercelApiPath } from "../src/utils/vercel-api-path.js";

export default function handler(request, response) {
  if (!restoreVercelApiPath(request)) {
    return response.status(400).json({ error: "Invalid API path" });
  }

  return app(request, response);
}
