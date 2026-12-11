import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

// Serveur de développement + petit point d'entrée pour le banc de test :
// la page y dépose ses mesures (lues ensuite par l'outil de vérification).
export default defineConfig({
  // date de publication de la version figée (vide sur le serveur de travail) : voir banc/publier-essai.mjs
  define: { __VERSION_ESSAI__: JSON.stringify('') },
  // Le port 5199 est celui de la version FIGÉE que teste Jordan (npm run essai:servir) :
  // le serveur de travail a le sien, et ne regarde pas les dossiers produits par les essais.
  server: { port: 5197, strictPort: true, watch: { ignored: ['**/.essai/**', '**/.essai-nouveau/**', '**/banc/captures/**', '**/banc/mesures/**'] } },
  plugins: [{
    name: 'banc-mesures',
    configureServer(server) {
      server.middlewares.use('/__mesure', (req, res) => {
        let corps = '';
        req.on('data', (c) => (corps += c));
        req.on('end', () => {
          const dossier = path.resolve('banc/mesures');
          fs.mkdirSync(dossier, { recursive: true });
          const nom = new URL(req.url ?? '', 'http://x').searchParams.get('nom') ?? 'mesure';
          fs.writeFileSync(path.join(dossier, nom.replace(/[^\w-]/g, '_') + '.json'), corps);
          res.end('ok');
        });
      });
    },
  }],
});
