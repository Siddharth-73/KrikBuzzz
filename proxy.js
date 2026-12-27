// Pages Functions forward only the two application routes to our fixed origin.
export function forward({ request, env }) {
  if (env.BACKEND) return env.BACKEND.fetch(request);
  const from = new URL(request.url);
  const to = new URL(env.BACKEND_ORIGIN);
  to.pathname = from.pathname;
  to.search = from.search;
  return fetch(new Request(to, request));
}
