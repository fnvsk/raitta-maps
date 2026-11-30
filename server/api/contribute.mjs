import placeInfo from './_place-info.mjs';
import studentEvent from './_student-event.mjs';

const HANDLERS = { place: placeInfo, event: studentEvent };

export const config = { api: { bodyParser: { sizeLimit: '6mb' } } };

export default function handler(req, res) {
  const run = HANDLERS[String(req.query.kind ?? '')];
  if (!run) return res.status(404).end();
  return run(req, res);
}
