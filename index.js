import axios from "axios";
import * as cheerio from "cheerio";
import express from 'express';
import bodyParser from 'body-parser';
import os from 'os';
const app = express();
import * as ytdl from '@distube/ytdl-core'
import cors from 'cors';
app.use(cors({
    origin: [
        'https://djsona.vercel.app',
        'http://localhost:54202',
        'http://localhost'
    ]
}));

// const FFmpeg = require('fluent-ffmpeg')
// const { PassThrough } = require('stream')
// const fs = require('fs')

app.use(bodyParser.json());

async function stream(uri) {
    const yt = new ytdl.Ytdl()

    const info = await yt.getInfo(uri)
    return yt.download(info, { quality: ytdl.Quality.HighestAudio, filter: { hasAudio: true, hasVideo: false } })
}

app.get("/probe", (req, res) => res.end("ok"));

app.get("/getSong", async (req, res) => {
    if (!req.query.id) return res.json({ error: "No id in query." }).status(403)
    const url = `https://www.youtube.com/watch?v=${req.query.id}`;
    const yt = new ytdl.Ytdl()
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
        streamUrl: ytdl.chooseFormat(song.formats, { quality: ytdl.Quality.HighestAudio, filter: { hasAudio: true, hasVideo: false } }).url
        // thumbnail: song.videoDetails.thumbnail.thumbnails.pop().url
    })
})

app.get("/getStreamUrl", async (req, res) => {
    if (!req.query.id) return res.json({ error: "No id in query." }).status(403)
    const url = `https://www.youtube.com/watch?v=${req.query.id}`;
    const yt = new ytdl.Ytdl()
    const song = await yt.getInfo(url).catch(e => res.json({ error: e }).status(403))
    if (!song || !song.formats) return res.json({ error: "Couldn't get info for " + url }).status(403)
    res.send(ytdl.chooseFormat(song.formats, { quality: ytdl.Quality.HighestAudio, filter: { hasAudio: true, hasVideo: false } }).url)
})

app.get("/getNext", async (req, res) => {
    const url = `https://youtu.be/${req.query.id}`;
    const song = await ytdl.getInfo(url).catch(e => res.json({ error: e }).status(403))
    if (!song.related_videos) res.json({ error: "Couldn't get related videos." }).status(403)
    res.json(song.related_videos ? song.related_videos.map(e => e.id) : []);
})

app.get("/getStream", async (req, res) => {
    const url = `https://www.youtube.com/watch?v=${req.query.id}`;

    // const fileStream = fs.createWriteStream("zabi.mp3", { encoding: "binary" });
    res.type("mp3");
    const streym = await stream(url);
    streym.pipe(res);
    // fs.writeFileSync("zabi.mp3", fileStream);
    // fileStream.pipe(res);
    // res.end(fileStream);
})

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