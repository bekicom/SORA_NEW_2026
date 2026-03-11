const { MongoClient } = require("mongodb");

const oldUri =
  "mongodb+srv://adelkauz6_db_user:v1r9bYk0Flw2EuOF@cluster0.udforxq.mongodb.net/";
const oldDbName = "test"; // Atlasdagi baza nomi
const newDbName = "sora"; // Local baza nomi

async function migrate() {
  const oldClient = new MongoClient(oldUri);
  const newClient = new MongoClient("mongodb://127.0.0.1:27017");

  try {
    await oldClient.connect();
    await newClient.connect();

    const oldDb = oldClient.db(oldDbName);
    const newDb = newClient.db(newDbName);

    const collections = await oldDb.listCollections().toArray();

    for (const { name } of collections) {
      console.log(`⏳ ${name} collection ko‘chirilmoqda...`);

      const docs = await oldDb.collection(name).find().toArray();

      if (docs.length > 0) {
        await newDb.collection(name).deleteMany({});
        await newDb.collection(name).insertMany(docs);
        console.log(`✅ ${name} (${docs.length} ta hujjat) ko‘chirildi`);
      } else {
        console.log(`⚠️ ${name} bo‘sh, o‘tkazib yuborildi`);
      }
    }

    console.log("🎉 Migration tugadi!");
  } catch (err) {
    console.error("❌ Xato:", err);
  } finally {
    await oldClient.cnodelose();
    await newClient.close();
  }
}

migrate();
