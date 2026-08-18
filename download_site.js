const fs = require('fs');
const path = require('path');

const TARGET_URL = 'https://pas.reyanshhrahulacademy.com/org-yt';
const OUTPUT_DIR = __dirname;
const ASSETS_DIR = path.join(OUTPUT_DIR, 'assets');

// Helper to make directory recursive
function ensureDirExists(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
}

async function downloadFile(url, destPath) {
    try {
        console.log(`Downloading: ${url} -> ${destPath}`);
        // Ensure parent directory exists
        ensureDirExists(path.dirname(destPath));

        const response = await fetch(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP status ${response.status}`);
        }

        const buffer = await response.arrayBuffer();
        fs.writeFileSync(destPath, Buffer.from(buffer));
        return true;
    } catch (error) {
        console.error(`Failed to download ${url}:`, error.message);
        return false;
    }
}

async function main() {
    console.log('--- STARTING CLONE PROCESS ---');
    
    // 1. Fetch original HTML
    console.log(`Fetching landing page HTML from ${TARGET_URL}...`);
    let html = '';
    try {
        const response = await fetch(TARGET_URL, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
            }
        });
        html = await response.text();
    } catch (err) {
        console.error('Error fetching target HTML:', err);
        process.exit(1);
    }

    // 2. Discover FlexiFunnels-specific stylesheets, scripts, and images
    const cssToDownload = new Set();
    const jsToDownload = new Set();
    const imagesToDownload = new Set();

    // Regexes for scraping
    // Stylesheets
    const cssRegex = /https:\/\/assets\.flexifunnels\.com\/css\/[a-zA-Z0-9_\-\.]+\.css/gi;
    let match;
    while ((match = cssRegex.exec(html)) !== null) {
        cssToDownload.add(match[0]);
    }

    // JS scripts
    const jsRegex = /https:\/\/(?:app|assets)\.flexifunnels\.com\/js\/[a-zA-Z0-9_\-\.]+\.js(?:\?v=[a-zA-Z0-9_\-\.]+)?/gi;
    while ((match = jsRegex.exec(html)) !== null) {
        jsToDownload.add(match[0]);
    }

    // Images
    // Search for images on img.flexifunnels.com (including resolutions)
    const imgDomainRegex = /https:\/\/img\.flexifunnels\.com\/images\/20326\/(?:[0-9]+\/)?[a-zA-Z0-9_\-\.]+/gi;
    while ((match = imgDomainRegex.exec(html)) !== null) {
        imagesToDownload.add(match[0]);
    }

    // Search for any other images on assets.flexifunnels.com
    const assetsImgRegex = /https:\/\/assets\.flexifunnels\.com\/images\/[a-zA-Z0-9_\-\.]+/gi;
    while ((match = assetsImgRegex.exec(html)) !== null) {
        imagesToDownload.add(match[0]);
    }

    // Search inside style/CSS text or inline style attributes in html for background-image url(...)
    const bgUrlRegex = /url\(['"]?(https:\/\/(?:img|assets)\.flexifunnels\.com\/[^'")]+)['"]?\)/gi;
    while ((match = bgUrlRegex.exec(html)) !== null) {
        imagesToDownload.add(match[1]);
    }

    console.log(`\nDiscovered:`);
    console.log(`- ${cssToDownload.size} CSS files`);
    console.log(`- ${jsToDownload.size} JS files`);
    console.log(`- ${imagesToDownload.size} Image resources`);

    // 3. Download assets
    // A mapping to keep track of URL -> local path replacements
    const urlReplacements = [];

    // CSS download & mapping
    for (const cssUrl of cssToDownload) {
        const urlObj = new URL(cssUrl);
        const fileName = path.basename(urlObj.pathname);
        const localPath = path.join(ASSETS_DIR, 'css', fileName);
        const relativeUrl = `assets/css/${fileName}`;

        const success = await downloadFile(cssUrl, localPath);
        if (success) {
            urlReplacements.push({ remote: cssUrl, local: relativeUrl });
        }
    }

    // JS download & mapping
    for (const jsUrl of jsToDownload) {
        const urlObj = new URL(jsUrl);
        const fileName = path.basename(urlObj.pathname); // strips query parameters too
        const localPath = path.join(ASSETS_DIR, 'js', fileName);
        const relativeUrl = `assets/js/${fileName}`;

        const success = await downloadFile(jsUrl, localPath);
        if (success) {
            urlReplacements.push({ remote: jsUrl, local: relativeUrl });
        }
    }

    // Images download & mapping
    for (const imgUrl of imagesToDownload) {
        const urlObj = new URL(imgUrl);
        // Find relative path after /images/20326/ or /images/
        let relativePathInImages = '';
        if (urlObj.pathname.includes('/images/20326/')) {
            relativePathInImages = urlObj.pathname.substring(urlObj.pathname.indexOf('/images/20326/') + 14);
        } else if (urlObj.pathname.includes('/images/')) {
            relativePathInImages = urlObj.pathname.substring(urlObj.pathname.indexOf('/images/') + 8);
        } else {
            relativePathInImages = path.basename(urlObj.pathname);
        }

        // Clean up relative path in case of query params or odd ending slashes
        relativePathInImages = relativePathInImages.replace(/^\//, '');

        const localPath = path.join(ASSETS_DIR, 'images', relativePathInImages);
        const relativeUrl = `assets/images/${relativePathInImages}`;

        const success = await downloadFile(imgUrl, localPath);
        if (success) {
            urlReplacements.push({ remote: imgUrl, local: relativeUrl });
        }
    }

    // 4. Download background images referenced in downloaded CSS files
    // Let's scan all downloaded CSS files for remote URLs and download them too
    const localCssDir = path.join(ASSETS_DIR, 'css');
    if (fs.existsSync(localCssDir)) {
        const cssFiles = fs.readdirSync(localCssDir);
        for (const cssFile of cssFiles) {
            const cssPath = path.join(localCssDir, cssFile);
            let cssContent = fs.readFileSync(cssPath, 'utf8');
            let cssUpdated = false;

            const cssBgRegex = /url\(['"]?(https:\/\/[^'")\s]+)['"]?\)/gi;
            let cssMatch;
            const cssAssetsToDownload = new Set();
            while ((cssMatch = cssBgRegex.exec(cssContent)) !== null) {
                cssAssetsToDownload.add(cssMatch[1]);
            }

            for (const assetUrl of cssAssetsToDownload) {
                const urlObj = new URL(assetUrl);
                // Save it under assets/images or assets/fonts depending on type
                const ext = path.extname(urlObj.pathname).toLowerCase();
                let category = 'images';
                if (['.woff', '.woff2', '.ttf', '.eot', '.otf'].includes(ext)) {
                    category = 'fonts';
                }

                let relativePath = '';
                if (urlObj.pathname.includes('/images/20326/')) {
                    relativePath = urlObj.pathname.substring(urlObj.pathname.indexOf('/images/20326/') + 14);
                } else if (urlObj.pathname.includes('/images/')) {
                    relativePath = urlObj.pathname.substring(urlObj.pathname.indexOf('/images/') + 8);
                } else {
                    relativePath = path.basename(urlObj.pathname);
                }
                relativePath = relativePath.replace(/^\//, '');

                const localPath = path.join(ASSETS_DIR, category, relativePath);
                // The CSS file is in assets/css/ and the asset is in assets/images/ or assets/fonts/
                // So the relative URL from assets/css/protected.css is ../images/relativePath or ../fonts/relativePath
                const relativeUrlFromCss = `../${category}/${relativePath}`;

                const success = await downloadFile(assetUrl, localPath);
                if (success) {
                    // Replace in CSS content
                    cssContent = cssContent.split(assetUrl).join(relativeUrlFromCss);
                    cssUpdated = true;
                }
            }

            if (cssUpdated) {
                fs.writeFileSync(cssPath, cssContent, 'utf8');
                console.log(`Updated assets references in CSS file: ${cssFile}`);
            }
        }
    }

    // 5. Rewrite original HTML
    console.log('\nRewriting index.html...');
    let rewrittenHtml = html;

    // Order replacements by length descending to prevent substring mismatch replacement issues
    urlReplacements.sort((a, b) => b.remote.length - a.remote.length);

    for (const replacement of urlReplacements) {
        // Strip query params for matching JS files in script tags
        const searchVal = replacement.remote;
        // In index.html, there might be occurrences with query params or escaped strings
        // Standard replacement
        rewrittenHtml = rewrittenHtml.split(searchVal).join(replacement.local);
        
        // Also check if searchVal had query params (e.g. ft-control.js?v=0.2)
        // If it was written in HTML with query param, replace that exact string too
        const parsedUrl = new URL(searchVal);
        if (parsedUrl.search) {
            rewrittenHtml = rewrittenHtml.split(searchVal + parsedUrl.search).join(replacement.local);
        }
    }

    // Write final output file
    const indexPath = path.join(OUTPUT_DIR, 'index.html');
    fs.writeFileSync(indexPath, rewrittenHtml, 'utf8');
    console.log(`Saved cloned page to: ${indexPath}`);
    console.log('--- CLONING PROCESS COMPLETED SUCCESSFULY ---');
}

main();
