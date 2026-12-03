import 'dotenv/config';

export const port = Number(process.env.PORT || 4000);
export const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(value => value.trim());
export function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in server/.env`);
  return value;
}
