const express = require('express')
const app = express()
app.use(express.json())

const {open} = require('sqlite')
const sqlite3 = require('sqlite3')
const path = require('path')
const bcrypt = require('bcrypt')
const jwt = require('jsonwebtoken')

const databasePath = path.join(__dirname, 'twitterClone.db')
let database = null

const initializeDBAndServer = async () => {
  try {
    database = await open({
      filename: databasePath,
      driver: sqlite3.Database,
    })
    app.listen(3000, () => {
      console.log('Server is running at http://localhost:3000/')
    })
  } catch (e) {
    console.log(`DB Error: ${e.message}`)
  }
}

initializeDBAndServer()

//API 1
app.post('/register/', async (request, response) => {
  const {username, password, name, gender} = request.body
  const hashedPassword = await bcrypt.hash(password, 10)
  const selectUserQuery = `SELECT * FROM user WHERE username = '${username}';`
  const dbUser = await database.get(selectUserQuery)

  if (dbUser === undefined) {
    const creatUserQuery = `
    INSERT INTO 
    user (username, password, name, gender)
    VALUES (
      '${username}',
      '${hashedPassword}',
      '${name}',
      '${gender}'
    );`
    if (password.length < 6) {
      response.status(400)
      response.send('Password is too short')
    } else {
      await database.run(creatUserQuery)
      response.status(200)
      response.send('User created successfully')
    }
  } else {
    response.status(400)
    response.send('User already exists')
  }
})

//API 2
app.post('/login/', async (request, response) => {
  const {username, password} = request.body
  const selectUserQuery = `SELECT * FROM user WHERE username = '${username}';`
  const dbUser = await database.get(selectUserQuery)

  if (dbUser === undefined) {
    response.status(400)
    response.send('Invalid user')
  } else {
    const isPaswordMatched = await bcrypt.compare(password, dbUser.password)
    if (isPaswordMatched) {
      const payload = {
        username: username,
      }
      const jwtToken = jwt.sign(payload, 'mySecretCode')
      response.send({jwtToken})
    } else {
      response.status(400)
      response.send('Invalid password')
    }
  }
})

const authenticateToken = (request, response, next) => {
  let jwtToken
  const authHeader = request.headers['authorization']
  if (authHeader !== undefined) {
    jwtToken = authHeader.split(' ')[1]
  }
  if (jwtToken === undefined) {
    response.status(401)
    response.send('Invalid JWT Token')
  } else {
    jwt.verify(jwtToken, 'mySecretCode', async (error, payload) => {
      if (error) {
        response.status(401)
        response.send('Invalid JWT Token')
      } else {
        request.username = payload.username
        next()
      }
    })
  }
}

//API 3
app.get('/user/tweets/feed/', authenticateToken, async (request, response) => {
  const {username} = request
  const userQuery = `SELECT user_id FROM user WHERE username = '${username}';`
  const user = await database.get(userQuery)
  const userId = user.user_id

  const getTweetsQuery = `
     SELECT user.username, tweet.tweet, tweet.date_time AS dateTime 
     FROM follower
     JOIN tweet ON follower.following_user_id = tweet.user_id
     JOIN user ON tweet.user_id = user.user_id
     WHERE follower.follower_user_id = ${userId}
     ORDER BY tweet.date_time DESC 
     LIMIT 4
   `
  const tweets = await database.all(getTweetsQuery)
  response.send(tweets)
})

//API 4
app.get('/user/following/', authenticateToken, async (request, response) => {
  const {username} = request
  const userQuery = `SELECT user_id FROM user WHERE username = '${username}';`
  const user = await database.get(userQuery)
  const userId = user.user_id

  const getUserQuery = `
     SELECT user.name
     FROM follower
     JOIN user ON follower.following_user_id = user.user_id
     WHERE follower.follower_user_id = ${userId}
   `
  const userData = await database.all(getUserQuery)
  response.send(userData)
})

//API 5
app.get('/user/followers/', authenticateToken, async (request, response) => {
  const {username} = request
  const userQuery = `SELECT user_id FROM user WHERE username = '${username}';`
  const user = await database.get(userQuery)
  const userId = user.user_id

  const getUserQuery = `
     SELECT user.name
     FROM follower
     JOIN user ON follower.follower_user_id = user.user_id
     WHERE follower.following_user_id = ${userId}
   `
  const userData = await database.all(getUserQuery)
  response.send(userData)
})

// API 6

app.get('/tweets/:tweetId/', authenticateToken, async (request, response) => {
  const {tweetId} = request.params
  const {username} = request
  const userQuery = `SELECT user_id FROM user WHERE username = '${username}';`
  const user = await database.get(userQuery)
  const userId = user.user_id

  const tweetAuthorCheck = `SELECT user_id FROM tweet WHERE tweet_id = ${tweetId}`
  const author = await database.get(tweetAuthorCheck)
  const followingCheck = await database.get(`
      SELECT * FROM follower 
      WHERE follower_user_id = ${userId} 
      AND following_user_id = ${author.user_id}
    `)
  if (!followingCheck) {
    response.status(401).send('Invalid Request')
    return
  } else {
    const getUserQuery = `
          SELECT tweet.tweet, COUNT(DISTINCT like.like_id) AS likes, 
            COUNT(DISTINCT reply.reply_id) AS replies, tweet.date_time AS dateTime
          FROM tweet
          LEFT JOIN like ON tweet.tweet_id = like.tweet_id
          LEFT JOIN reply ON tweet.tweet_id = reply.tweet_id
          WHERE tweet.tweet_id = ${tweetId}
            AND tweet.user_id IN (
              SELECT following_user_id FROM follower WHERE follower_user_id = ${userId}
          );`

    const userData = await database.get(getUserQuery)

    if (userData !== undefined) {
      response.send(userData)
    } else {
      response.status(401)
      response.send('Invalid Request')
    }
  }
})

//API 7

app.get(
  '/tweets/:tweetId/likes/',
  authenticateToken,
  async (request, response) => {
    const {tweetId} = request.params
    const {username} = request
    const userQuery = `SELECT user_id FROM user WHERE username = '${username}';`
    const user = await database.get(userQuery)
    const userId = user.user_id

    const tweetAuthorCheck = `SELECT user_id FROM tweet WHERE tweet_id = ${tweetId}`
    const author = await database.get(tweetAuthorCheck)
    const followingCheck = await database.get(`
      SELECT * FROM follower 
      WHERE follower_user_id = ${userId} 
      AND following_user_id = ${author.user_id}
    `)
    if (!followingCheck) {
      response.status(401).send('Invalid Request')
      return
    } else {
      const followerSql = `
          SELECT user.username
          FROM like
          INNER JOIN user ON like.user_id = user.user_id
          WHERE like.tweet_id = ${tweetId}`

      const likesList = await database.all(followerSql)

      if (likesList !== undefined) {
        response.send({likes: likesList.map(item => item.username)})
      } else {
        response.status(401)
        response.send('Invalid Request')
      }
    }
  },
)

// API 8

app.get(
  '/tweets/:tweetId/replies/',
  authenticateToken,
  async (request, response) => {
    const {tweetId} = request.params
    const {username} = request
    const userQuery = `SELECT user_id FROM user WHERE username = '${username}';`
    const user = await database.get(userQuery)
    const userId = user.user_id

    const tweetAuthorCheck = `SELECT user_id FROM tweet WHERE tweet_id = ${tweetId}`
    const author = await database.get(tweetAuthorCheck)
    const followingCheck = await database.get(`
      SELECT * FROM follower 
      WHERE follower_user_id = ${userId} 
      AND following_user_id = ${author.user_id}
    `)
    if (!followingCheck) {
      response.status(401).send('Invalid Request')
      return
    } else {
      const getUserQuery = `SELECT user.name, reply.reply 
    FROM reply 
    JOIN user ON reply.user_id = user.user_id 
    WHERE reply.tweet_id = ${tweetId}`

      const userData = await database.all(getUserQuery)

      if (userData !== undefined) {
        response.send({replies: userData})
      } else {
        response.status(401)
        response.send('Invalid Request')
      }
    }
  },
)

//API 9
app.get('/user/tweets/', authenticateToken, async (request, response) => {
  const {username} = request
  const userQuery = `SELECT user_id FROM user WHERE username = '${username}';`
  const user = await database.get(userQuery)
  const userId = user.user_id

  const getUserQuery = `
      SELECT tweet.tweet, COUNT(DISTINCT like.like_id) AS likes, 
        COUNT(DISTINCT reply.reply_id) AS replies, tweet.date_time AS dateTime
      FROM tweet
      LEFT JOIN like ON tweet.tweet_id = like.tweet_id
      LEFT JOIN reply ON tweet.tweet_id = reply.tweet_id
      WHERE tweet.user_id = ${userId}
      GROUP BY tweet.tweet_id`

  const userData = await database.all(getUserQuery)
  response.send(userData)
})

// API 10

app.post('/user/tweets/', authenticateToken, async (request, response) => {
  const {username} = request
  const userQuery = `SELECT user_id FROM user WHERE username = '${username}';`
  const user = await database.get(userQuery)
  const userId = user.user_id

  const {tweet} = request.body
  const postQuery = `INSERT INTO tweet (tweet, user_id) 
                      VALUES ('${tweet}', ${userId})`
  await database.run(postQuery)
  response.send('Created a Tweet')
})

// API 11
app.delete(
  '/tweets/:tweetId/',
  authenticateToken,
  async (request, response) => {
    const {tweetId} = request.params
    const {username} = request
    const userQuery = `SELECT user_id FROM user WHERE username = '${username}';`
    const user = await database.get(userQuery)
    const userId = user.user_id

    const deleteQuery = `
      DELETE FROM tweet 
      WHERE tweet_id = ${tweetId} 
        AND user_id = ${userId}`
    const result = await database.run(deleteQuery)
    if (result.changes > 0) {
      response.send('Tweet Removed')
    } else {
      response.status(401).send('Invalid Request')
    }
  },
)

module.exports = app
