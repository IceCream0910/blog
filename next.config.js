
module.exports = {
    webpack: (config, { isServer }) => {
        if (!isServer) {
            config.resolve.fallback = {
                ...config.resolve.fallback,
                worker_threads: false,
            };
        }
        return config;
    },
    async headers() {
        return [{
            source: "/interactive-sandbox.html",
            headers: [{
                key: "Content-Security-Policy",
                value: "sandbox allow-scripts",
            }],
        }];
    },
    async redirects() {
        return [{ source: "/manual_sitemap.xml", destination: "/sitemap.xml", permanent: true }];
    },
    async rewrites() {
        return [{ source: "/sitemap-:part([A-Za-z0-9_-]+).xml", destination: "/sitemaps/:part" }];
    },
    staticPageGenerationTimeout: 300,
};
