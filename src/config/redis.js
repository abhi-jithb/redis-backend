import { createClient } from "redis";

const redisClient = createClient({
    url: process.env.REDIS_URL,
    disableOfflineQueue: true
});

redisClient.on("error", (err) => {
    console.error("Redis Error:", err);
});

redisClient.on("reconnecting", () => {
    console.log("Redis reconnecting...");
});

redisClient.on("ready", () => {
    console.log("Redis is ready!");
});

export default redisClient;