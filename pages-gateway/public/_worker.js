// Forward only the public production host. Authentication and authorization
// remain in the existing application. Never cache, log or retry requests here.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!/^yalla-center(?:-[a-z0-9]+)?\.pages\.dev$/.test(url.hostname)) {
      return new Response("Not found", { status: 404 });
    }
    if (!env.CENTER) {
      return new Response("Service unavailable", { status: 503, headers: {"Cache-Control": "no-store"} });
    }
    return env.CENTER.fetch(request);
  }
};
