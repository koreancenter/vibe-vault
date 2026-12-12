export async function onRequest(context: { next: () => Promise<Response> }): Promise<Response> {
  const response = await context.next();
  if (response.status !== 404) return response;
  return new Response('Asset Not Found', {
    status: 404,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
