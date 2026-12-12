import express from "express";
import dotenv from "dotenv";
import redisClient from "./config/redis.js";

dotenv.config();

const app = express();

// Temporary mock database
const products = {
    "101": {
        id: 101,
        name: "Mechanical Keyboard",
        price: 2500,
        stock: 15
    },
    "102": {
        id: 102,
        name: "Gaming Mouse",
        price: 1200,
        stock: 30
    }
};

app.use(express.json());

await redisClient.connect();

console.log("Redis connected!");

app.get("/", (req, res) => {
    res.send("Redis Backend Running");
});

app.get("/test", async (req, res) => {
    await redisClient.set("message", "Hello from Node.js");

    const message = await redisClient.get("message");

    res.json({ message });
});


app.get("/products/:id", async (req, res) => {
    try {
        const { id } = req.params;
        const cacheKey = `product:${id}`;

        // 1. Check Redis
        const cachedProduct = await redisClient.get(cacheKey);

        // 2. Cache HIT
        if (cachedProduct !== null) {
            console.log("Cache HIT");

            // Check whether the cached result is negative
            if (cachedProduct === "NOT_FOUND") {
                return res.status(404).json({
                    source: "Redis",
                    message: "Product not found"
                });
            }

            return res.json({
                source: "Redis",
                product: JSON.parse(cachedProduct)
            });
        }

        // 3. Cache MISS
        console.log("Cache MISS");

        // 4. Check mock database
        const product = products[id];

        // 5. Negative caching
        if (!product) {
            await redisClient.set(
                cacheKey,
                "NOT_FOUND",
                { EX: 30 }
            );

            return res.status(404).json({
                source: "Mock Database",
                message: "Product not found"
            });
        }

        // 6. Normal caching
        await redisClient.set(
            cacheKey,
            JSON.stringify(product),
            { EX: 60 }
        );

        return res.json({
            source: "Mock Database",
            product
        });

    } catch (error) {
        console.error(error);

        return res.status(500).json({
            message: "Internal server error"
        });
    }
});


app.listen(process.env.PORT, () => {
    console.log(`Server running on port ${process.env.PORT}`);
});