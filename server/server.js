// ✅ Load env variables (Render automatically inject karega)
require("dotenv").config();

const express = require("express");
const admin = require("firebase-admin");
const axios = require("axios");
const cors = require("cors");

const app = express();

// ✅ Middlewares
app.use(cors());
app.use(express.json());

/*
🔥 IMPORTANT:
❌ serviceAccountKey.json use NAHI karna
❌ require('./serviceAccountKey.json') NAHI karna
❌ SERVICE_ACCOUNT_PATH NAHI use karna

✅ Firebase JSON Render ENV se aayega
*/
const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);

// ✅ Firebase initialize
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

const db = admin.firestore();

/*
========================================
✅ HEALTH CHECK ROUTE
========================================
*/
app.get("/", (req, res) => {
  res.send("Server is running");
});

/*
========================================
🚀 BROADCAST NOTIFICATION ROUTE
========================================
✔ sirf pushEnabled users
✔ invalid token auto remove
✔ history save
*/
app.post("/send-broadcast", async (req, res) => {
  try {
    const { title, body, link } = req.body;

    // ✅ Validation
    if (!title || !body) {
      return res.status(400).json({
        error: "Title and body required",
      });
    }

    console.log("🚀 Broadcast started");

    // ✅ Get users from Firestore
    const snapshot = await db
      .collection("users")
      .where("pushEnabled", "==", true)
      .get();

    const users = [];

    snapshot.forEach((doc) => {
      const data = doc.data();

      if (data.expoPushToken) {
        users.push({
          id: doc.id,
          token: data.expoPushToken,
        });
      }
    });

    // ✅ No users case
    if (users.length === 0) {
      return res.json({
        success: true,
        totalTokens: 0,
        message: "No push-enabled users found",
      });
    }

    let totalSent = 0;

    // ✅ Send in chunks (Expo limit safe)
    for (let i = 0; i < users.length; i += 100) {
      const chunk = users.slice(i, i + 100);

      const messages = chunk.map((u) => ({
        to: u.token,
        sound: "default",
        title,
        body,
        data: { link: link || null },
      }));

      const response = await axios.post(
        "https://exp.host/--/api/v2/push/send",
        messages,
        {
          headers: {
            "Content-Type": "application/json",
          },
        }
      );

      const results = response?.data?.data || [];

      // ✅ Remove invalid tokens
      for (let j = 0; j < results.length; j++) {
        if (
          results[j]?.status === "error" &&
          results[j]?.details?.error === "DeviceNotRegistered"
        ) {
          await db.collection("users").doc(chunk[j].id).update({
            expoPushToken: admin.firestore.FieldValue.delete(),
          });

          console.log(`🗑 Removed invalid token: ${chunk[j].id}`);
        }
      }

      totalSent += messages.length;
    }

    // ✅ Save history
    await db.collection("notification_history").add({
      title,
      body,
      link: link || null,
      totalSent,
      sentAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    console.log("✅ Broadcast completed");

    res.json({
      success: true,
      totalTokens: totalSent,
    });
  } catch (error) {
    console.error("❌ Broadcast error:", error);

    res.status(500).json({
      error: error.message || "Internal server error",
    });
  }
});

/*
========================================
👤 DEMO ADMIN CREATE
========================================
*/
app.post("/init-demo-admin", async (req, res) => {
  try {
    const demoEmail = "demo.admin@ansari.com";
    const demoPassword = "Demo1234";
    const demoName = "Demo Admin";

    let userRecord;

    try {
      userRecord = await admin.auth().getUserByEmail(demoEmail);
    } catch {
      userRecord = null;
    }

    if (!userRecord) {
      userRecord = await admin.auth().createUser({
        email: demoEmail,
        password: demoPassword,
        displayName: demoName,
      });
    }

    await db.collection("admins").doc(userRecord.uid).set(
      {
        uid: userRecord.uid,
        fullName: demoName,
        email: demoEmail,
        role: "admin",
        isDemo: true,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    res.json({
      success: true,
      email: demoEmail,
      password: demoPassword,
    });
  } catch (error) {
    console.error("❌ Init demo admin error:", error);

    res.status(500).json({
      error: error.message,
    });
  }
});

/*
========================================
👤 CREATE ADMIN
========================================
*/
app.post("/create-admin", async (req, res) => {
  try {
    const { fullName, email, password } = req.body;

    if (!fullName || !email || !password || password.length < 6) {
      return res.status(400).json({
        error: "fullName, email, password required (min 6)",
      });
    }

    const userRecord = await admin.auth().createUser({
      email,
      password,
      displayName: fullName,
    });

    await db.collection("admins").doc(userRecord.uid).set({
      uid: userRecord.uid,
      fullName,
      email,
      role: "admin",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    res.json({
      uid: userRecord.uid,
      email: userRecord.email,
    });
  } catch (error) {
    console.error("❌ Create admin error:", error);

    res.status(500).json({
      error: error.message,
    });
  }
});

/*
========================================
🚀 START SERVER
========================================
*/
const PORT = process.env.PORT || 10000;

app.listen(PORT, () => {
  console.log(`✅ Server running on port ${PORT}`);
});