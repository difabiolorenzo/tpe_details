"use strict";

/* Service worker : garde les fichiers de l'application en cache pour fonctionner sans réseau.
   Changer VERSION à chaque modification des fichiers pour forcer la mise à jour. */

const VERSION = "repartition-10";
const FICHIERS = ["./", "index.html", "style.css", "app.js", "manifest.webmanifest", "icone.svg",
    "icones/icone-192.png", "icones/icone-512.png", "icones/icone-maskable-512.png", "icones/apple-touch-icon.png"];

self.addEventListener("install", e => {
    e.waitUntil(caches.open(VERSION).then(cache => cache.addAll(FICHIERS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
    e.waitUntil(
        caches.keys()
            .then(cles => Promise.all(cles.filter(c => c !== VERSION).map(c => caches.delete(c))))
            .then(() => self.clients.claim()),
    );
});

// Réseau d'abord (pour avoir la dernière version), cache si hors-ligne.
self.addEventListener("fetch", e => {
    if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
    e.respondWith(
        fetch(e.request.url, { cache: "no-cache" }) // revalide auprès du serveur, ignore le cache HTTP
            .then(reponse => {
                const copie = reponse.clone();
                caches.open(VERSION).then(cache => cache.put(e.request, copie));
                return reponse;
            })
            .catch(() => caches.match(e.request, { ignoreSearch: true })),
    );
});
