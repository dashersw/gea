import { Component } from '@geajs/core'

export default class ErrorRenderPage extends Component {
  created() {
    throw new Error('Render explosion')
  }
}
