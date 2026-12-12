
import express from "express";
import "dotenv/config";
import redisClient from "./config/redis.js";

const app = express();

app.use(express.json());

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

// Connect Redis without blocking Express
redisClient.connect().catch((err) => {
    console.error("Redis unavailable:", err.message);
});

// Redis connection status
redisClient.on("ready", () => {
    console.log("Redis connected!");
});

// Home route
app.get("/", (req, res) => {
    res.send("Redis Backend Running");
});

// Test Redis route
app.get("/test", async (req, res) => {
    try {
        await redisClient.set("message", "Hello from Node.js");

        const message = await redisClient.get("message");

        res.json({ message });
    } catch (error) {
        res.status(503).json({
            message: "Redis unavailable"
        });
    }
});


const rateLimitScript = `
    local key = KEYS[1]
    local window = tonumber(ARGV[1])

    local count = redis.call("INCR", key)

    if count == 1 then
        redis.call("EXPIRE", key, window)
    end

    local ttl = redis.call("TTL", key)

    return {count, ttl}
`;

const rateLimiter = async (req, res, next) => {
    try {
        // Identify the client
        const ip = req.ip;

        // Unique Redis key for this client's rate limit
        const key = `rate-limit:${ip}`;

        // Allow maximum 5 requests per 60 seconds
        const maxRequests = 5;
        const windowSeconds = 60;

        if (!redisClient.isReady) {
            console.warn("Rate limiter unavailable: allowing request");
            return next();
        }

        // Execute atomic Redis script
        const result = await redisClient.eval(rateLimitScript, {
            keys: [key],
            arguments: [String(windowSeconds)]
        });

        const [count, ttl] = result;

        console.log(`IP: ${ip} | Requests: ${count}`);

        // Block requests exceeding the limit
        if (count > maxRequests) {
            res.set("Retry-After", String(ttl));

            return res.status(429).json({
                message: "Too many requests. Try again later.",
                limit: maxRequests,
                retryAfter: ttl
            });
        }

        next();

    } catch (error) {
        console.error("Rate limiter error:", error.message);

        // Fail open: continue if Redis is unavailable
        next();
    }
};

app.use("/products", rateLimiter);
// GET product with caching and negative caching
app.get("/products/:id", async (req, res) => {
    try {
        const { id } = req.params;
        const cacheKey = `product:${id}`;

        // 1. Try Redis first
        if (redisClient.isReady) {
            try {
                const cachedProduct = await redisClient.get(cacheKey);

                if (cachedProduct !== null) {
                    console.log("Cache HIT");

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

                console.log("Cache MISS");

            } catch (error) {
                console.warn("Redis read failed:", error.message);
            }
        } else {
            console.log("Redis unavailable: bypassing cache");
        }

        // 2. Fetch from mock database
        const product = products[id];

        if (!product) {
            // Negative caching
            if (redisClient.isReady) {
                try {
                    await redisClient.set(
                        cacheKey,
                        "NOT_FOUND",
                        { EX: 30 }
                    );
                } catch (error) {
                    console.warn("Negative cache failed:", error.message);
                }
            }

            return res.status(404).json({
                source: "Mock Database",
                message: "Product not found"
            });
        }

        // 3. Store product in Redis
        if (redisClient.isReady) {
            try {
                await redisClient.set(
                    cacheKey,
                    JSON.stringify(product),
                    { EX: 60 }
                );
            } catch (error) {
                console.warn("Redis write failed:", error.message);
            }
        }

        // 4. Return database result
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

// PUT product and invalidate cache
app.put("/products/:id", async (req, res) => {
    try {
        const { id } = req.params;
        const { price, stock } = req.body;

        // 1. Check product existence
        const product = products[id];

        if (!product) {
            return res.status(404).json({
                message: "Product not found"
            });
        }

        // 2. Update mock database
        if (price !== undefined) {
            product.price = price;
        }

        if (stock !== undefined) {
            product.stock = stock;
        }

        // 3. Invalidate Redis cache
        if (redisClient.isReady) {
            try {
                await redisClient.del(`product:${id}`);

                console.log(`Cache invalidated: product:${id}`);

            } catch (error) {
                console.warn(
                    "Cache invalidation failed:",
                    error.message
                );
            }
        } else {
            console.warn(
                `Redis unavailable: could not invalidate product:${id}`
            );
        }

        // 4. Return updated product
        return res.json({
            message: "Product updated successfully",
            product
        });

    } catch (error) {
        console.error(error);

        return res.status(500).json({
            message: "Internal server error"
        });
    }
});

// Start Express
app.listen(process.env.PORT || 3000, () => {
    console.log(`Server running on port ${process.env.PORT || 3000}`);
});
