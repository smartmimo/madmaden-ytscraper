import axios from "axios";
import * as cheerio from "cheerio";
import express from 'express';
import bodyParser from 'body-parser';
import os from 'os';
const app = express();
import * as ytdl from '@distube/ytdl-core'
import cors from 'cors';
app.use(cors({
    origin: '*'
}));

// const FFmpeg = require('fluent-ffmpeg')
// const { PassThrough } = require('stream')
// const fs = require('fs')

app.use(bodyParser.json());
const yt = new ytdl.Ytdl({ clients: [ytdl.Client.VisionOS] })

app.get("/probe", (req, res) => res.end("ok"));

app.get("/getSong", async (req, res) => {
    if (!req.query.id) return res.json({ error: "No id in query." }).status(403)
    const url = `https://www.youtube.com/watch?v=${req.query.id}`;

    const song = await yt.getInfo(url).catch(e => res.json({ error: e }).status(403))
    if (!song.videoDetails) return res.json({ error: "Couldn't get song." }).status(403)
    res.json({
        id: req.query.id,
        title: (song.videoDetails.media && song.videoDetails.media.song) ? song.videoDetails.media.song : song.videoDetails.title,
        artist: song.videoDetails.media ? song.videoDetails.media.artist || "" : "",
        seconds: parseInt(song.videoDetails.lengthSeconds),
        thumbnail: song.videoDetails.thumbnails.length > 0 ? song.videoDetails.thumbnails.pop().url : null,
        publishDate: song.videoDetails.publishDate,
        views: song.videoDetails.viewCount,
        streamUrl: `${req.protocol}://${req.get('host')}/getStream?id=${req.query.id}`,
        originalStreamUrl: ytdl.chooseFormat(song.formats, { quality: ytdl.Quality.HighestAudio, filter: { hasAudio: true, hasVideo: false } }).url
        // thumbnail: song.videoDetails.thumbnail.thumbnails.pop().url
    })
})

app.get("/getStreamUrl", async (req, res) => {
    if (!req.query.id) return res.json({ error: "No id in query." }).status(403)
    const url = `https://www.youtube.com/watch?v=${req.query.id}`;

    const song = await yt.getInfo(url).catch(e => res.json({ error: e }).status(403))
    if (!song || !song.formats) return res.json({ error: "Couldn't get info for " + url }).status(403)
    res.send(ytdl.chooseFormat(song.formats, { quality: ytdl.Quality.HighestAudio, filter: { hasAudio: true, hasVideo: false } }).url)
})

app.get("/getNext", async (req, res) => {
    const url = `https://youtu.be/${req.query.id}`;
    const song = await yt.getInfo(url).catch(e => res.json({ error: e }).status(403))
    if (!song.related_videos) res.json({ error: "Couldn't get related videos." }).status(403)
    res.json(song.related_videos ? song.related_videos.map(e => e.id) : []);
})

app.get("/getStream", async (req, res) => {
    try {
        const url = `https://www.youtube.com/watch?v=${req.query.id}`;
        const info = await yt.getInfo(url);

        const format = ytdl.chooseFormat(info.formats, {
            quality: ytdl.Quality.HighestAudio,
            filter: { hasAudio: true, hasVideo: false }
        });

        const size = Number(format.contentLength);
        const range = req.headers.range;

        if (!Number.isSafeInteger(size) || size <= 0) {
            return res.status(500).send("Audio size unavailable");
        }

        const match = range?.match(/^bytes=(\d*)-(\d*)$/);

        if (range && !match) {
            return res.status(416).set("Content-Range", `bytes */${size}`).end();
        }

        let start = 0;
        let end = size - 1;

        if (match) {
            if (match[1]) {
                start = Number(match[1]);
                if (match[2]) end = Number(match[2]);
            } else if (match[2]) {
                start = Math.max(0, size - Number(match[2]));
            }

            end = Math.min(end, size - 1);

            if (start > end || start >= size || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
                return res.status(416).set("Content-Range", `bytes */${size}`).end();
            }
        }

        res.status(range ? 206 : 200);
        res.set({
            "Content-Type": format.mimeType?.split(";")[0] || "application/octet-stream",
            "Accept-Ranges": "bytes",
            "Content-Length": end - start + 1,
            ...(range && { "Content-Range": `bytes ${start}-${end}/${size}` })
        });

        const audio = yt.download(info, {
            format,
            range: { start, end }
        });

        audio.on("error", err => {
            console.error(err);
            res.destroy(err);
        });

        res.on("close", () => audio.destroy());

        audio.pipe(res);

    } catch (err) {
        console.error(err);
        if (!res.headersSent) res.status(500).send("Streaming error");
        else res.destroy(err);
    }
});

app.get("/search", async (req, res) => {
    if (!req.query.query) return res.status(400).end("Missing params.");
    const result = await axios("https://www.youtube.com/results?search_query=" + req.query.query);
    try {
        const $ = cheerio.load(result.data);
        var el;
        $("script").each((i, e) => {
            if ($(e).html().includes('var ytInitialData')) {
                el = $(e);
                return;
            }
        })
        if (!el) throw new Error("Can't find element.");
        eval($(el).html());
        if (!ytInitialData) throw new Error("Wrong element.");

        const items = ytInitialData.contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer.contents[0].itemSectionRenderer.contents.filter(e => Object.keys(e).includes("videoRenderer"))
        const results = []

        for (const elem of items) {

            const item = elem.videoRenderer
            results.push({
                id: {
                    videoId: item.videoId
                },
                snippet: {
                    title: item.title.runs[0].text,
                    durationString: item.lengthText?.simpleText,
                    viewsString: item.shortViewCountText?.simpleText,
                    publishTimeString: item.publishedTimeText?.simpleText,
                    thumbnails: {
                        "high": item.thumbnail.thumbnails.sort((a, b) => b.width - a.width)[0]
                    }
                }
            })
        }
        res.json({ items: results });
    } catch (error) {
        res.status(400).end(error.message);
    }
})

const server = app.listen(process.env.PORT || 3000, () => {
    const privateIp = getIPAddress()
    axios("https://api.ipify.org?format=text").then(res => {
        const externalIp = res.data;
        console.log(`Public: \x1b[33m${externalIp}:${server.address().port}\x1b[0m\nPrivate: \x1b[33m${privateIp}:${server.address().port}\x1b[0m`)
    })
}).on('error', e => {
    console.log(e.message)
})


function getIPAddress() {
    var interfaces = os.networkInterfaces();
    for (var devName in interfaces) {
        var iface = interfaces[devName];

        for (var i = 0; i < iface.length; i++) {
            var alias = iface[i];
            if (alias.family === 'IPv4' && alias.address !== '127.0.0.1' && !alias.internal)
                return alias.address;
        }
    }
    return '0.0.0.0';
}