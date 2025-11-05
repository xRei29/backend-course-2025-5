#!/usr/bin/env node

import { Command } from 'commander';
import http from 'http';
import fs from 'fs/promises';
import path from 'path';
import superagent from 'superagent';

const program = new Command();

program
  .requiredOption('-h, --host <host>', 'адреса сервера')
  .requiredOption('-p, --port <port>', 'порт сервера')
  .requiredOption('-c, --cache <cache>', 'шлях до директорії кешу')
  .parse(process.argv);

const options = program.opts();

async function ensureCacheDir() {
  try {
    await fs.access(options.cache);
  } catch (error) {
    await fs.mkdir(options.cache, { recursive: true });
    console.log(`Створено директорію кешу: ${options.cache}`);
  }
}

function getCachePath(statusCode) {
  return path.join(options.cache, `${statusCode}.jpg`);
}

async function fetchFromHttpCat(statusCode) {
  try {
    const response = await superagent
      .get(`https://http.cat/${statusCode}`)
      .responseType('blob');
    
    return response.body;
  } catch (error) {
    return null;
  }
}

async function handleRequest(req, res) {
  const statusCode = req.url.slice(1);
  
  if (!/^\d{3}$/.test(statusCode)) {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('Invalid status code');
    return;
  }

  const cachePath = getCachePath(statusCode);

  switch (req.method) {
    case 'GET':
      await handleGet(req, res, statusCode, cachePath);
      break;
    case 'PUT':
      await handlePut(req, res, statusCode, cachePath);
      break;
    case 'DELETE':
      await handleDelete(req, res, statusCode, cachePath);
      break;
    default:
      res.writeHead(405, { 'Content-Type': 'text/plain' });
      res.end('Method Not Allowed');
  }
}

async function handleGet(req, res, statusCode, cachePath) {
  try {
    // Спершу пробуємо з кешу
    const image = await fs.readFile(cachePath);
    res.writeHead(200, { 'Content-Type': 'image/jpeg' });
    res.end(image);
  } catch (error) {
    // Якщо немає в кеші, пробуємо отримати з http.cat
    console.log(`Картинка для ${statusCode} не знайдена в кеші, запит до http.cat...`);
    const image = await fetchFromHttpCat(statusCode);
    
    if (image) {
      // Зберігаємо в кеш для майбутніх запитів
      await fs.writeFile(cachePath, image);
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      res.end(image);
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
    }
  }
}

async function handlePut(req, res, statusCode, cachePath) {
  const chunks = [];
  
  req.on('data', chunk => chunks.push(chunk));
  req.on('end', async () => {
    try {
      const image = Buffer.concat(chunks);
      await fs.writeFile(cachePath, image);
      res.writeHead(201, { 'Content-Type': 'text/plain' });
      res.end('Created');
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal Server Error');
    }
  });
}

async function handleDelete(req, res, statusCode, cachePath) {
  try {
    await fs.unlink(cachePath);
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('OK');
  } catch (error) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }
}

async function startServer() {
  await ensureCacheDir();
  
  const server = http.createServer(handleRequest);

  server.listen(options.port, options.host, () => {
    console.log(`Проксі-сервер запущено на http://${options.host}:${options.port}`);
    console.log(`Директорія кешу: ${options.cache}`);
  });

  server.on('error', (error) => {
    console.error('Помилка сервера:', error);
  });
}

startServer().catch(console.error);