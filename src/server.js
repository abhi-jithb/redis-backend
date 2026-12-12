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

        // 1. Check Redis first
        const cachedProduct = await redisClient.get(`product:${id}`);

        // 2. Cache HIT
        if (cachedProduct) {
            console.log("Cache HIT");

            return res.json({
                source: "Redis",
                product: JSON.parse(cachedProduct)
            });
        }

        // 3. Cache MISS
        console.log("Cache MISS");

        // Simulate database lookup
        const product = products[id];

        if (!product) {
            return res.status(404).json({
                message: "Product not found"
            });
        }

        // 4. Store product in Redis for 60 seconds
        await redisClient.set(
            `product:${id}`,
            JSON.stringify(product),
            { EX: 60 }
        );

        // 5. Return product
        res.json({
            source: "Mock Database",
            product
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            message: "Internal server error"
        });
    }
});

app.listen(process.env.PORT, () => {
    console.log(`Server running on port ${process.env.PORT}`);
});